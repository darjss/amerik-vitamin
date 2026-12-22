import type { ListRestockWaitlist } from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { desc, eq, isNotNull, isNull } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";

const { brands, products, restockWaitlists } = schema;

export const listRestockWaitlist = Effect.fn("listRestockWaitlist")(function* listRestockWaitlist(
  input: ListRestockWaitlist,
) {
  const db = yield* Database;
  const filter = input.filter ?? "active";

  const whereClause = Match.value(filter).pipe(
    Match.when("active", () => isNull(restockWaitlists.notifiedAt)),
    Match.when("notified", () => isNotNull(restockWaitlists.notifiedAt)),
    Match.when("all", () => undefined),
    Match.exhaustive,
  );

  return yield* db
    .select({
      id: restockWaitlists.id,
      productId: restockWaitlists.productId,
      productName: products.name,
      productNameMn: products.nameMn,
      brandName: brands.name,
      stock: products.stock,
      channel: restockWaitlists.channel,
      contact: restockWaitlists.contact,
      createdAt: restockWaitlists.createdAt,
      notifiedAt: restockWaitlists.notifiedAt,
    })
    .from(restockWaitlists)
    .innerJoin(products, eq(products.id, restockWaitlists.productId))
    .innerJoin(brands, eq(brands.id, products.brandId))
    .where(whereClause)
    .orderBy(desc(restockWaitlists.createdAt))
    .limit(200)
    .pipe(dieOnDatabaseError);
});
