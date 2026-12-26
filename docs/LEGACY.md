# vit-store autopsy

`darjss/vit-store` at `~/dev/vit-store` is the old system. It made real money. It's also full of bugs that look like features. Read this before porting anything.

Where these bugs came from, what the owner kept asking agents to do, and the repos before vit-store: [private/legacy/](private/legacy/README.md).

**Rule: recover behavior, write new code.** Before you touch a vit-store file, write down the behavior you want, then build that behavior here against COMMERCE-RULES.

**`apps/messenger` is now `apps/bot`.** Its texts, prompt and matching rules came over word for word. Its queue, retries, crash recovery and 12-hour pause did not: Pi Durable and the API's chat calls replace them. See [STACK.md](STACK.md#messenger-is-ported-as-effect-code-decided).

## Behavior worth recovering

| Behavior                                                                                                          | Where in vit-store                                                                    |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| QPay invoice and callback, re-checked before it counts                                                            | `packages/api/src/lib/payments/qpay.ts`, `apps/server/src/routes/payments.ts`         |
| Khaan matching: exact amount, payment number or phone in the description, fingerprint unique per bank transaction | `apps/server/src/lib/khaan/match-transfer.ts`, `ecom_vit_khan_bank_credit`            |
| Khaan polling after a customer claims they paid                                                                   | `apps/server/src/durable-objects/transfer-reconciliation-object.ts`                   |
| tu-delivery dispatch with a duplicate guard                                                                       | `packages/api/src/lib/integrations/delivery/index.ts`, `delivery_dispatch`            |
| Telegram admin: order alerts, morning brief, callback buttons                                                     | `apps/messenger/src/admin/`, `packages/api/src/lib/integrations/admin-notifications/` |
| Pricing formula                                                                                                   | `packages/api/src/lib/ai-product/constants.ts`                                        |
| AI product extraction from Amazon URLs (store the ASIN this time)                                                 | `packages/api/src/lib/ai-product/*`                                                   |
| Screenshot import for purchases                                                                                   | `packages/api/src/routers/admin/ai-purchase.ts`                                       |
| Catalog matcher for invoice lines                                                                                 | `packages/api/src/lib/ai/product-match.ts`                                            |
| Restock waitlist                                                                                                  | `restock_subscription` table                                                          |
| Phone label batch printing over Bluetooth                                                                         | open PR #294                                                                          |
| PNG OG images                                                                                                     | open PR #255                                                                          |

## Bugs to never repeat

1. **The name rebuild.** `routers/admin/product.ts:493` rebuilds the name as `${brand} ${name} ${potency} ${amount}` from a form that already loaded the full name. Every save stacks the prefix and regenerates the slug without keeping the old one, so indexed URLs 404.
2. **Edit validated with the add schema.** `features/products/form/product-form.tsx:50` requires stock ≥ 1 and price ≥ 20000, so stock-0 products can't be edited. Saves overwrite live stock with the stale form value (`queries/products/admin.ts:351`).
3. **Fractional average cost into an integer column.** `queries/payments.ts:73` into `sales.product_cost`.
4. **All-or-nothing paid-order edits behind a generic toast** (`order.ts:539-550, 655-659`).
5. **Wrong stock math on transitions.** Cancel and refund don't return stock, delete only returns it when the payment succeeded, and stock can go negative silently.
6. **Search cards built from fake data** (`brandId: 0, categoryId: 0`) and then used for editing.
7. **Four cache layers.** A KV cache that's never invalidated (dashboards about 50 minutes stale) and an Upstash index rebuilt in full on every write (edits snap back).
8. **Orders keyed to `customers.phone`, an integer**, so changing a phone fails.
9. **A new Postgres pool per `db()` call**, never closed.
10. **Product update isn't atomic.** Images are soft-deleted outside the transaction with `Promise.allSettled` swallowing errors.
11. **SEO.** The sitemap lists noindex stubs and duplicates, the "301s" are meta-refresh pages returning 200, OG images are SVG, and Product JSON-LD lacks `gtin`.
12. **Two sources of truth.** `tags` is text holding JSON. `out_of_stock` is a manual status next to the stock count. Migrations drifted from the journal.
13. **Handoff on a timer.** The bot pauses for 12 hours and then talks again on its own, mid-conversation.

## Data facts

- **Tables are prefixed `ecom_vit_`** and live in the same PlanetScale database v2 uses. The schema descends from a December 2024 Next.js + Turso repo (`darjss/ecom-dashboard`).
- **Prod has 652 products, 483 orders, 367 customers, 0 purchase rows and 0 cart rows.**
- **Products have no gtin, upc or asin column.** `amount` is a varchar pill count. `dailyIntake` defaults to 0, which means unknown. `oldSlugs` is jsonb.

## Migration into v2

It's a reconciliation, rehearsed on a local dump first:

| Legacy                                                 | v2                                                                                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `created` orders                                       | `cancelled` while unpaid. Payment makes them `paid` on the next mirror run, unless a person changed or cancelled them here |
| `pending` orders with a successful payment             | `paid`                                                                                                                     |
| `pending` orders without a successful payment          | `new`                                                                                                                      |
| `shipped` or `delivered` orders                        | `delivered`                                                                                                                |
| `cancelled` or `refunded` orders                       | `cancelled`                                                                                                                |
| soft-deleted orders and their payments                 | skipped                                                                                                                    |
| `source = 'messenger'` (migration `0026_order_source`) | `cod`, `messenger_bot`                                                                                                     |
| `source = 'admin'` (migration `0026_order_source`)     | `cod`, `messenger_human`                                                                                                   |
| `source = 'web'` (migration `0026_order_source`)       | `prepay`, `web`                                                                                                            |
| `source IS NULL` and priced lines sum exactly to total | `cod`, `messenger_human`, delivery fee 0                                                                                   |
| `source IS NULL` and every other order                 | `prepay`, `web` (delivery fee from `total - line_amount`)                                                                  |
| `sales.product_cost = 0`                               | `null`                                                                                                                     |
| successful payments                                    | payments, `provider_ref` = QPay invoice id or Khaan fingerprint                                                            |
| customer phone integer                                 | 8-digit text                                                                                                               |
| current slug and `oldSlugs`                            | slug history                                                                                                               |

Since vit-store #115 (2026-06-30) `created` means unpaid and `pending` means paid and waiting to ship. `legacy-mirror.ts` never blindly flips pre-2026-10-15 `pending` orders to `delivered`; it maps strictly by real payment and fulfillment state. It reads `ecom_vit_order.source` (`web` | `messenger` | `admin`, migration `0026_order_source`) explicitly, falling back to the priced-line heuristic only when `source` is `NULL`, and uses a `LEFT JOIN` on `ecom_vit_customer` so orphan orders are never dropped. All v2 deliveries use the flat `7,000₮` fee from `shop.store_config`.

`vp run import-legacy` in `packages/ops` copies customers, orders, payments, order events and order lines in one transaction, matched on `legacy_id`. It prints the counts and sums from both sides and rolls back on any mismatch.

- Without flags it is a rehearsal and saves nothing. `--apply` saves. A second run adds only what is new.
- `pending` orders are left out, because every one of them would land in the packing list. `--with-open` includes them. After a `--with-open` run, always use that flag.
- `--decisions=<file>` includes the `pending` orders and settles the ones the old store never closed. Those created before `deliveredBefore` become `delivered`, the listed `cancelled` ones become `cancelled`, and `keepOpen` ones stay as they are. Orders created before `paidBefore`, and the ones listed in `paid`, get a transfer payment for what is still owed, marked `legacy-settled:<id>`. Each run rebuilds those payments, so it can run again on switch day. After a `--decisions` run, always pass the file.
- It changes no stock and queues no messages.
- Lines whose old slug matches no product keep the slug in `legacy_order_lines`. A run after the product exists, or after its old slug is in `slug_history`, links them.

The finished orders were imported into production on 2026-12-24: 696 orders, 312 payments, 1,161 lines.

**vit-store gets no new work.** The one exception is a fix that stops live data corruption while it still runs.

## Open vit-store PRs

- **Close as superseded:** #332, #143.
- **Close under the rewrite:** #121, #225, #234, #244, #248.
- **Leave open as reference:** #294 (label printing) and #255 (PNG OG). Their behavior gets recovered here.
