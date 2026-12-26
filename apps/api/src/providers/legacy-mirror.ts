import type { OrderStatus } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import {
  backfillLegacyLineProducts,
  insertLegacyLines,
  insertLegacyPayments,
  insertMissingOrderEvents,
  insertNewLegacyOrders,
  insertResolvedOrderLines,
  prepareLegacyLines,
  readLegacySnapshot,
  saveLegacyCustomers,
} from "@amerik/ops";
import { and, eq, inArray, ne, notExists, notInArray, or } from "drizzle-orm";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";

const { deliveryDispatches, legacyOrderLines, orderEvents, orders } = schema;

export const MIRROR_ACTOR = "legacy-mirror";

const MIRROR_ACTORS = [MIRROR_ACTOR, "legacy-import"];

export const legacyMirrorEnabled = Config.Boolean("LEGACY_MIRROR_ENABLED").pipe(
  Config.withDefault(false),
);

const PRESERVED_STATUSES = new Set<OrderStatus>(["ready_to_pack", "shipped", "delivered"]);

type NewOrders = Effect.Success<ReturnType<typeof insertNewLegacyOrders>>;

const updateUntouchedOrders = Effect.fn("LegacyMirror.updateUntouchedOrders")(
  function* updateUntouchedOrders({ entries, fresh }: NewOrders) {
    const db = yield* Database;

    const human = db
      .select({ id: orderEvents.orderId })
      .from(orderEvents)
      .where(and(eq(orderEvents.orderId, orders.id), notInArray(orderEvents.actor, MIRROR_ACTORS)));

    const pending = db
      .select({ id: deliveryDispatches.orderId })
      .from(deliveryDispatches)
      .where(
        and(eq(deliveryDispatches.orderId, orders.id), eq(deliveryDispatches.status, "pending")),
      );

    const cancelledByDecision = db
      .select({ id: orderEvents.orderId })
      .from(orderEvents)
      .where(
        and(
          eq(orderEvents.orderId, orders.id),
          eq(orderEvents.type, "cancelled"),
          eq(orderEvents.data, { legacyStatus: "pending" }),
        ),
      );

    const mutable = and(
      or(ne(orders.status, "cancelled"), notExists(cancelledByDecision)),
      notInArray(orders.status, [...PRESERVED_STATUSES]),
      notExists(human),
      notExists(pending),
    );

    const open = entries.filter(
      ({ current, fields }) =>
        current !== undefined &&
        !PRESERVED_STATUSES.has(current.fields.status) &&
        (current.fields.status !== "cancelled" || fields.status !== "cancelled"),
    );

    const locked = yield* db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          inArray(
            orders.id,
            open.map((row) => row.id),
          ),
          mutable,
        ),
      )
      .orderBy(orders.id)
      .for("update");

    const eligible = new Set([...fresh, ...locked].map((row) => row.id));

    const changes = open.filter(
      (row) => eligible.has(row.id) && !Equal.equals(row.current?.fields, row.fields),
    );

    const updates = yield* Effect.forEach(changes, ({ id, fields }) =>
      db
        .update(orders)
        .set(fields)
        .where(and(eq(orders.id, id), mutable))
        .returning({ id: orders.id }),
    );

    return { eligible, ordersUpdated: updates.flat().length };
  },
);

const applyMirror = Effect.fn("LegacyMirror.applyMirror")(function* applyMirror(
  legacy: Effect.Success<ReturnType<typeof readLegacySnapshot>>,
) {
  const mirrored = yield* saveLegacyCustomers(legacy.customers, (_current, row) => row);
  const placed = yield* insertNewLegacyOrders(legacy.orders, mirrored.customerIds);
  const { eligible, ordersUpdated } = yield* updateUntouchedOrders(placed);

  yield* insertMissingOrderEvents({
    entries: placed.entries.filter((row) => eligible.has(row.id)),
    actor: MIRROR_ACTOR,
    recordedBy: MIRROR_ACTORS,
  });

  const paymentsInserted = yield* insertLegacyPayments(
    legacy.payments,
    placed.orderIds,
    MIRROR_ACTOR,
  );

  const { lines, productBySlug, unresolved } = yield* prepareLegacyLines(
    legacy.lines,
    placed.orderIds,
  );

  yield* backfillLegacyLineProducts(
    productBySlug,
    inArray(legacyOrderLines.orderId, [...eligible]),
  );
  yield* insertResolvedOrderLines(
    lines.filter(({ orderId }) => orderId !== null && eligible.has(orderId)),
  );
  const linesInserted = yield* insertLegacyLines(lines);

  return {
    customersUpserted: mirrored.inserted + mirrored.updated,
    ordersInserted: placed.fresh.length,
    ordersUpdated,
    ordersPreserved: placed.entries.length - eligible.size,
    paymentsInserted,
    linesInserted,
    unresolvedLines: unresolved,
  };
}, transaction);

export const runLegacyOrderMirror = Effect.fn("LegacyMirror.runLegacyOrderMirror")(
  function* runLegacyOrderMirror() {
    return yield* applyMirror(yield* readLegacySnapshot("all"));
  },
  dieOnDatabaseError,
);
