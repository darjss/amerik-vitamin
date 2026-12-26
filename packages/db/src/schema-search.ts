import type { SearchLogId, SearchRunId, SearchTermId, SearchVisitorId } from "@amerik/contracts";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { shop } from "./schema-base.ts";

export const searchTermKind = shop.enum("search_term_kind", [
  "ingredient",
  "audience",
  "brand",
  "form",
  "need",
  "shelf",
  "filler",
  "link",
  "product",
]);

export const searchTermStatus = shop.enum("search_term_status", ["live", "rejected", "undone"]);

export const searchOutcome = shop.enum("search_outcome", ["found", "not_carried", "unknown"]);

export const searchTerms = shop.table(
  "search_terms",
  {
    id: uuid("id").$type<SearchTermId>().primaryKey(),
    word: text("word").notNull(),
    spelling: text("spelling").notNull(),
    kind: searchTermKind("kind").notNull(),
    target: text("target").notNull(),
    rank: integer("rank").notNull().default(0),
    status: searchTermStatus("status").notNull(),
    source: text("source").notNull(),
    reason: text("reason").notNull(),
    people: integer("people").notNull().default(0),
    runId: uuid("run_id").$type<SearchRunId>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("search_terms_one_target_idx")
      .on(table.spelling)
      .where(sql`status = 'live' AND kind <> 'link'`),
    uniqueIndex("search_terms_link_idx")
      .on(table.spelling, table.target)
      .where(sql`status = 'live' AND kind = 'link'`),
    index("search_terms_first_letter_idx")
      .on(sql`left(spelling, 1)`)
      .where(sql`status = 'live'`),
    index("search_terms_run_idx").on(table.runId),
    check("search_terms_spelling_check", sql`${table.spelling} <> ''`),
  ],
);

export const searchLog = shop.table(
  "search_log",
  {
    id: uuid("id").$type<SearchLogId>().primaryKey(),
    day: date("day").notNull(),
    visitorId: uuid("visitor_id").$type<SearchVisitorId>().notNull(),
    query: text("query").notNull(),
    outcome: searchOutcome("outcome").notNull(),
    targets: text("targets")
      .array()
      .notNull()
      .default(sql`'{}'`),
    results: integer("results").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    uniqueIndex("search_log_once_a_day_idx").on(table.day, table.visitorId, table.query),
    check("search_log_query_check", sql`length(${table.query}) BETWEEN 1 AND 40`),
  ],
);
