import * as PgClient from "@effect/sql-pg/PgClient";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import { Database } from "./database.ts";
import { applyMigrations } from "./migrations.ts";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export const testDatabase = Layer.unwrap(
  Effect.gen(function* makeTestDatabase() {
    const url = new URL(Redacted.value(yield* Config.Redacted("DATABASE_URL")));

    yield* LOOPBACK_HOSTS.has(url.hostname)
      ? Effect.void
      : Effect.die(
          new Error(
            `testDatabase refuses non-loopback DATABASE_URL host "${url.hostname}" (Scar #12).`,
          ),
        );

    const name = `amerik_test_${crypto.randomUUID().replaceAll("-", "")}`;

    const admin = yield* Layer.build(PgClient.layer({ url: Redacted.make(url.href) })).pipe(
      Effect.map(Context.get(PgClient.PgClient)),
    );

    yield* Effect.acquireRelease(admin.unsafe(`CREATE DATABASE "${name}"`), () =>
      admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`).pipe(Effect.orDie),
    );

    url.pathname = `/${name}`;

    return Layer.effectDiscard(applyMigrations).pipe(
      Layer.provideMerge(Database.fromUrl(Redacted.make(url.href))),
    );
  }).pipe(Effect.orDie),
);

export const LEGACY_TABLES = [
  `CREATE TABLE public.ecom_vit_customer (
    id integer PRIMARY KEY,
    phone text,
    address text,
    created_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_order (
    id integer PRIMARY KEY,
    order_number varchar(8) NOT NULL UNIQUE,
    customer_phone text NOT NULL,
    status text NOT NULL,
    source text,
    delivery_provider text NOT NULL,
    address text,
    notes text,
    total integer NOT NULL,
    created_at timestamp without time zone NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_payment (
    id integer PRIMARY KEY,
    order_id integer NOT NULL,
    amount integer NOT NULL,
    provider text NOT NULL,
    invoice_id text,
    payment_number text,
    status text NOT NULL,
    created_at timestamp without time zone NOT NULL,
    updated_at timestamp without time zone NOT NULL,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_order_detail (
    id integer PRIMARY KEY,
    order_id integer NOT NULL,
    product_id integer NOT NULL REFERENCES public.ecom_vit_product(id),
    quantity integer NOT NULL,
    price integer,
    deleted_at timestamp without time zone
  )`,
  `CREATE TABLE public.ecom_vit_khan_bank_credit (
    id integer PRIMARY KEY,
    payment_number text NOT NULL,
    fingerprint text NOT NULL
  )`,
];
