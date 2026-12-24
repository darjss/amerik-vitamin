# Production Scars (`vit-store` → v2)

Every failure recorded here happened in production on `vit-store`. Before porting a handler, read the scar that guards it. Each row maps what broke to the exact schema, lint, runtime, or E2E invariant preventing a repeat in Amerik Vitamin v2.

> **Verification mapping:** Scenarios `01`–`05` are defined in [MASTER-PLAN.md](MASTER-PLAN.md#8-e2e-verification-scenarios-0105).

---

## Scar 01 — Only 1 of 137 bank transfers matched

- **What broke:** Only 1 of 137 incoming transfers matched automatically.
- **Why:** The `khaan-client` poller read account `4145`, while customers transferred to account `7435`.
- **Preventing invariants:**
  - Delete `khaan-client` and the `4145` poller completely.
  - Read account `7435` exclusively from `shop.store_config`.
  - Forward incoming SMS from the dedicated iPhone Shortcut to `POST /khan-sms`.
  - Deduplicate every SMS credit in SQL with a unique `khan_bank_credit.sha256` constraint.
  - Test split payments, duplicate forwards, and manual payment claims with 1,000 `fast-check` sequences against real Postgres 17.

## Scar 02 — 30% of bank deep links failed in Facebook WebView

- **What broke:** Sono failed 65% of the time and Khan Bank failed 27% of the time inside Facebook's in-app browser. Clipboard copy could also fail silently with no fallback.
- **Why:** Client-only deep links assumed the bank app would hand off and that `navigator.clipboard` would always be permitted.
- **Preventing invariants:**
  - Render QPay QR, FB-safe bank links, amount, account `7435`, and **Copy 7435** in the initial server HTML response of `/pay/:order`.
  - Lint rule `amerik/no-client-only-payment` forbids client-only payment rendering.
  - Scenario `05` forces `deeplinkNoHandoff` and clipboard denial, verifying the `Copy 7435` `execCommand` fallback and Bombadil temporal check (`amountVisible && accountVisible`).

## Scar 03 — QPay looked unpaid after payment

- **What broke:** Bank logos returned `404` and payment confirmation lagged 10 to 48 seconds, making customers think their transfer failed.
- **Why:** External logo URLs broke and the page relied on slow or dropped webhooks without active foreground re-checking.
- **Preventing invariants:**
  - Serve all bank logos locally from app assets.
  - On `visibilitychange`, poll `/pay/:order` status every 2 seconds for 1 minute.
  - Never trust the QPay callback body: re-verify every callback directly with QPay's API.
  - Sweep unpaid invoices younger than 2 hours on cron in case a callback never arrives.
  - Replay duplicate and out-of-order callbacks in Scenario `01`.

## Scar 04 — 114 paid orders stayed stuck in `pending`

- **What broke:** 114 paid orders were never dispatched and disappeared from Mom's view.
- **Why:** The packing screen filtered only orders placed "today", and packing checkmarks lived in one phone's `localStorage`. A late-night payment vanished the next morning.
- **Preventing invariants:**
  - Read all outstanding bags from the `to_ship` queue regardless of creation date.
  - Store all packing ticks in Postgres.
  - Lint rule `amerik/no-localstorage-ops-state` bans operational state in `localStorage`.
  - Scenario `04` carries a paid order across midnight, reloads the page after picking, and dispatches the TU batch once.

## Scar 05 — TU Delivery payload drift & `AU-` ID prefixes

- **What broke:** Retries created duplicate dispatches and `AU-`-prefixed order IDs failed to match webhook callbacks.
- **Why:** Unverified webhook payloads, missing idempotency keys, and inconsistent ID formatting across retries.
- **Preventing invariants:**
  - Keep `getMoney: 0` **permanently** on TU dispatches (TU drivers never collect cash; unpaid Messenger orders are settled by bank transfer to the shop).
  - Strip the `AU-` prefix consistently.
  - Verify Dalai v3.2 HMAC signatures within a 5-minute window.
  - Resolve all three delivery zones (GREEN, YELLOW, RED) plus aimag cargo (_замын унаа_).
  - Enforce a unique constraint on `delivery_dispatches(order_id, fingerprint)` in SQL.

## Scar 06 — Freight cost overstated by ₮29,000 per tub

- **What broke:** Margin reporting hid or distorted ₮29,000 in freight cost on a single tub.
- **Why:** Missing product weights silently defaulted to `0` or `200 g`.
- **Preventing invariants:**
  - `weight_grams` allows `NULL` in the type and schema, never `0` or a guessed fallback.
  - SQL `CHECK` rejects zero and negative weights.
  - Margin reports flag products with `weight_grams IS NULL` and leave cost blank.
  - On arrival in `/arrivals`, freeze landed unit cost as `(USD + kg × USD/kg) × FX`; keep unknown legacy costs `null`, never `0`.

## Scar 07 — 823 orders had 824 payments

- **What broke:** A one-to-one legacy import dropped or misattributed money when an order had multiple payments.
- **Why:** The import assumed exactly one payment per order.
- **Preventing invariants:**
  - Make `legacy_number` unique **independently** on `shop.orders` and `shop.payments`.
  - Resolve `shop.legacy_order_lines` through `slug_history`; allow unmatched product IDs to stay `NULL` for manual review.
  - Scenario `02` compares counts and `₮` totals separately for orders and payments, then imports a second time to verify idempotency.

## Scar 08 — 236 duplicate events and 57 Facebook WebView crashes

- **What broke:** Double-counted analytics/events and crashes inside Facebook's mobile browser.
- **Why:** Astro `ClientRouter` / View Transitions interacted poorly with stale prerendered pages and the client-side `InventoryReconciler`.
- **Preventing invariants:**
  - Use Solid 2 edge SSR for `apps/store`.
  - Delete `ClientRouter`, View Transitions, and the client `InventoryReconciler`.
  - Checkout always reads live prices and stock from Postgres (never cached).
  - Verify at 390 px inside a Facebook-style WebView in Scenario `05`.

## Scar 09 — 12-hour bot silence and a leaked internal note

- **What broke:** The Messenger bot went silent for 12 hours, mishandled repeated card taps, and leaked an internal note to a customer.
- **Why:** Implicit pause flags, unguarded state transitions, and shared message storage for customer replies and internal notes.
- **Preventing invariants:**
  - Model pause, human handoff, and automatic resume explicitly in the handoff state machine.
  - A timed pause must expire even if no new message arrives.
  - Separate private/internal notes structurally from outbound customer replies.
  - Replay all 145 eval cases with a controlled clock and recorded HTTP/model responses in Scenario `03` (checking stale taps, prices, pauses, private notes, and duplicate orders).

## Scar 10 — Three conflicting delivery promises

- **What broke:** The shop simultaneously quoted `10:30`, `12:00`, or just `"today"` across storefront, bot, and admin.
- **Why:** Store operational constants were hardcoded in multiple files.
- **Preventing invariants:**
  - Store the `11:00` Ulaanbaatar cutoff, flat `7,000₮` delivery fee, and `7435` bank account in a single `shop.store_config` row.
  - Lint rule `amerik/no-hardcoded-store-config` rejects hardcoded fee, cutoff, and account literals in UI and API code.

## Scar 11 — Meta missed 85% of purchases

- **What broke:** Meta Conversions API missed ~85% of completed purchases.
- **Why:** Khan bank transfers bypassed the client-side purchase event path.
- **Preventing invariants:**
  - `PaymentService.confirm` writes `capi.purchase` to `shop.outbox` inside the **same Postgres transaction** whenever an order's balance clears.
  - Covers all three confirmation paths equally: QPay, Khan `7435` SMS, and payments recorded by hand.
  - Verified in Scenario `01`.

## Scar 12 — Postgres refused connections (`53300`)

- **What broke:** PlanetScale hit its 25-connection limit and returned SQL error `53300`, taking down requests.
- **Why:** Too many workers/scripts opened unmanaged Postgres pools directly against PlanetScale.
- **Preventing invariants:**
  - Cap `apps/api`'s Hyperdrive pool at **5 connections** with query cache **OFF**.
  - Read-only scripts and agents use `agent_ro` through PgBouncer with `max: 1`.
  - `apps/messenger` opens **zero** Postgres connections; it calls `apps/api` over a Worker Service Binding.
  - Local startup rejects non-loopback `DATABASE_URL` values to prevent accidental prod connections.
