import { newId, OutboxId } from "@amerik/contracts";
import { and, asc, eq, gt, inArray, isNull, lt, or, sql } from "drizzle-orm";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { Database, dieOnDatabaseError, transaction } from "./database.ts";
import { outbox, outboxKind } from "./schema.ts";

const MAX_ATTEMPTS = 50;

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

  yield* insert.onConflictDoNothing({ target: outbox.idempotencyKey });
});

export const claimOutbox = Effect.fn("claimOutbox")(function* claimOutbox(
  until: Date,
  limit: number,
  enabledKinds: ReadonlyArray<{
    readonly kind: (typeof outboxKind.enumValues)[number];
    readonly createdAfter: Date | undefined;
  }>,
) {
  const db = yield* Database;
  const now = DateTime.toDateUtc(yield* DateTime.now);

  const due = yield* db
    .select({ id: outbox.id })
    .from(outbox)
    .where(
      and(
        isNull(outbox.sentAt),
        or(
          inArray(outbox.kind, []),
          ...enabledKinds.map(({ kind, createdAfter }) =>
            and(
              eq(outbox.kind, kind),
              createdAfter === undefined ? undefined : gt(outbox.createdAt, createdAfter),
            ),
          ),
        ),
        lt(outbox.attempts, MAX_ATTEMPTS),
        or(isNull(outbox.claimedUntil), lt(outbox.claimedUntil, now)),
      ),
    )
    .orderBy(asc(outbox.attempts), asc(outbox.createdAt))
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
            createdAt: outbox.createdAt,
          });

  return rows.toSorted((a, b) => a.id.localeCompare(b.id));
}, transaction);

export const markSent = Effect.fn("markSent")(function* markSent(id: OutboxId) {
  const db = yield* Database;

  yield* db
    .update(outbox)
    .set({ sentAt: DateTime.toDateUtc(yield* DateTime.now) })
    .where(eq(outbox.id, id));
}, dieOnDatabaseError);

export const withdrawUnsent = Effect.fn("withdrawUnsent")(function* withdrawUnsent(
  idempotencyKey: string,
) {
  const db = yield* Database;

  yield* db
    .delete(outbox)
    .where(and(eq(outbox.idempotencyKey, idempotencyKey), isNull(outbox.sentAt)));
}, dieOnDatabaseError);

export const markFailed = Effect.fn("markFailed")(function* markFailed(id: OutboxId) {
  const db = yield* Database;

  yield* db
    .update(outbox)
    .set({ attempts: sql`${outbox.attempts} + 1` })
    .where(eq(outbox.id, id));
}, dieOnDatabaseError);
