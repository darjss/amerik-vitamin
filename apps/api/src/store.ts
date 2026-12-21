import {
  newId,
  ProductUnavailable,
  RestockWaitlistId,
  type WaitlistSubscribeInput,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema, transaction } from "@amerik/db";
import { and, eq, isNull, lte } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

const { storeConfig, products, restockWaitlists } = schema;

export const loadStoreConfig = Effect.fn("loadStoreConfig")(function* loadStoreConfig() {
  const db = yield* Database;
  const [config] = yield* db.select().from(storeConfig).where(eq(storeConfig.id, 1));

  return yield* Effect.fromNullishOr(config).pipe(Effect.orDie);
}, dieOnDatabaseError);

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
