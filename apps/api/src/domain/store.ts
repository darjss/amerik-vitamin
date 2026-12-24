import {
  newId,
  type ProductId,
  ProductUnavailable,
  RestockWaitlistId,
  type WaitlistSubscribeInput,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, notify, schema, transaction } from "@amerik/db";
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const { storeConfig, products, restockWaitlists } = schema;

export const loadStoreConfig = Effect.fn("loadStoreConfig")(function* loadStoreConfig() {
  const db = yield* Database;
  const [config] = yield* db.select().from(storeConfig).where(eq(storeConfig.id, 1));

  return yield* Effect.fromNullishOr(config).pipe(Effect.orDie);
}, dieOnDatabaseError);

export const wakeRestockWaitlist = Effect.fn("wakeRestockWaitlist")(function* wakeRestockWaitlist(
  productId: ProductId,
  previousStock: number | null,
  nextStock: number,
) {
  const db = yield* Database;
  const restocked = (previousStock ?? 0) <= 0 && nextStock > 0;

  yield* Effect.gen(function* notifyWaitlist() {
    const waiting = yield* db
      .select({
        id: restockWaitlists.id,
        channel: restockWaitlists.channel,
        contact: restockWaitlists.contact,
      })
      .from(restockWaitlists)
      .where(and(eq(restockWaitlists.productId, productId), isNull(restockWaitlists.notifiedAt)))
      .for("update");

    yield* Effect.gen(function* dispatch() {
      const now = DateTime.toDateUtc(yield* DateTime.now);
      const restockKey = `restock_waitlist:${productId}:${now.toISOString()}`;

      const [product] = yield* db
        .select({ name: products.name, nameMn: products.nameMn, slug: products.slug })
        .from(products)
        .where(eq(products.id, productId))
        .limit(1);

      const productLabel = product?.nameMn || product?.name || "Baraa";
      const smsName = product?.name || product?.nameMn || "Baraa";

      yield* db
        .update(restockWaitlists)
        .set({ notifiedAt: now, notifiedRestockKey: restockKey })
        .where(
          inArray(
            restockWaitlists.id,
            waiting.map((row) => row.id),
          ),
        );

      yield* Effect.forEach(
        waiting,
        (row) =>
          notify("restock_waitlist", `Amerik Vitamin: ${smsName} dahin orloo!`, {
            idempotencyKey: `restock_waitlist:${row.id}`,
            payload: {
              waitlistId: row.id,
              productId,
              productName: productLabel,
              productSlug: product?.slug,
              channel: row.channel,
              contact: row.contact,
            },
          }),
        { discard: true },
      );
    }).pipe(Effect.when(Effect.succeed(waiting.length > 0)));
  }).pipe(Effect.when(Effect.succeed(restocked)));
});

export const subscribeRestockWaitlist = Effect.fn("subscribeRestockWaitlist")(
  function* subscribeRestockWaitlist({ productId, phone }: WaitlistSubscribeInput) {
    const db = yield* Database;
    yield* db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(products.id, productId),
          eq(products.active, true),
          isNull(products.archivedAt),
          lte(products.stock, 0),
        ),
      )
      .for("update")
      .pipe(
        Effect.filterOrFail(
          (rows) => rows.length === 1,
          () => new ProductUnavailable({ productId }),
        ),
      );
    yield* db
      .insert(restockWaitlists)
      .values({
        id: yield* newId(RestockWaitlistId),
        productId,
        channel: "wesend_sms",
        contact: phone,
        createdAt: DateTime.toDateUtc(yield* DateTime.now),
      })
      .onConflictDoNothing();
  },
  transaction,
);
