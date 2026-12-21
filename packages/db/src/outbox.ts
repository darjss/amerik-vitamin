import { newId, OutboxId } from "@amerik/contracts";
import { and, asc, eq, inArray, isNull, lt, or, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError, transaction } from "./database.ts";
import { outbox, outboxKind } from "./schema.ts";

/** Failed sends: about four hours of 5-minute cron runs. A row past this stays unsent, for SQL to find. */
const MAX_ATTEMPTS = 50;

/** Queues an async outbox message. Call it inside the transaction of the change it reports. */
export const notify = Effect.fn("notify")(function* notify(
  kind: (typeof outboxKind.enumValues)[number],
  text: string,
  options?: { readonly idempotencyKey?: string; readonly payload?: unknown },
) {
  const db = yield* Database;

  const insert = db.insert(outbox).values({
    id: yield* newId(OutboxId),
    kind,
    text,
    idempotencyKey: options?.idempotencyKey,
    payload: options?.payload,
    createdAt: DateTime.toDateUtc(yield* DateTime.now),
  });

  if (options?.idempotencyKey !== undefined) {
    yield* insert.onConflictDoNothing({ target: outbox.idempotencyKey });

    return;
  }

  yield* insert;
});

/**
 * Claims up to `limit` unsent rows until `until`, oldest first, in one
 * transaction so the row locks hold until the lease is written. `SKIP LOCKED`
 * and the lease keep two dispatchers off the same row, so only a crash
 * between sending and `markSent` sends a row twice.
 */
export const claimOutbox = Effect.fn("claimOutbox")(function* claimOutbox(
  until: Date,
  limit: number,
) {
  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const due = yield* db
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      and(
        isNull(outbox.sentAt),
        lt(outbox.attempts, MAX_ATTEMPTS),
        or(isNull(outbox.claimedUntil), lt(outbox.claimedUntil, now)),
      ),
    )
    .orderBy(asc(outbox.createdAt))
    .limit(limit)
    .for("update", { skipLocked: true });

  const rows =
    due.length === 0
      ? []
      : yield* db
          .update(outbox)
          .set({ claimedUntil: until })
          .where(
            inArray(
              outbox.id,
              due.map((row) => row.id),
            ),
          )
          .returning({
            id: outbox.id,
            kind: outbox.kind,
            text: outbox.text,
            idempotencyKey: outbox.idempotencyKey,
            payload: outbox.payload,
          });

  // RETURNING has no order. UUIDv7 ids sort by creation time.
  return rows.toSorted((a, b) => a.id.localeCompare(b.id));
}, transaction);

export const markSent = Effect.fn("markSent")(function* markSent(id: OutboxId) {
  const db = yield* Database;

  yield* db
    .update(outbox)
    .set({ sentAt: DateTime.toDateUtc(yield* DateTime.now) })
    .where(eq(outbox.id, id));
}, dieOnDatabaseError);

/** Counts a failed send. A row the run never tried keeps its count. */
export const markFailed = Effect.fn("markFailed")(function* markFailed(id: OutboxId) {
  const db = yield* Database;

  yield* db
    .update(outbox)
    .set({ attempts: sql`${outbox.attempts} + 1` })
    .where(eq(outbox.id, id));
}, dieOnDatabaseError);
