# Master Plan — Amerik Vitamin Rewrite

Canonical engineering roadmap for the strangler-fig rewrite of Amerik Vitamin. Replaces the finished launch milestone (`docs/plan/01-launch.md`).

> **Goal:** Handle 50 paid orders/day, then 100. Mom only packs boxes and decides what to buy; software does everything else.

On December 9, Amerik Vitamin took 23 orders worth ₮4.5M while Mom still kept a paper notebook, ~230 Messenger messages/day, and 96% manual bank transfer confirmation (114 paid orders stuck at `pending`). The live catalog has 328 active SKUs across 62 brands; only 186 were in `shop.products`, with zero recorded costs.

- **Blueprint reference:** `amerik-vitamin-blueprint` (`https://html.darjs.dev/amerik-vitamin-blueprint`)
- **Admin v5 visual spec:** `https://html.darjs.dev/admin-ops-v5`
- **Production scars:** [SCARS.md](SCARS.md)
- **Locked commerce rules:** [COMMERCE-RULES.md](COMMERCE-RULES.md)

---

## 1. Architecture Summary

One set of commerce rules lives in `packages/core` (`@amerik/core`). Every channel — storefront, admin dashboard, Messenger bot, Telegram admin, and CLI ops — calls the same six Effect services (`OrderService`, `PaymentService`, `StockService`, `CatalogService`, `DeliveryService`, `SupplyService`).

- **Callers:** `apps/store` (RPC), `apps/web` (RPC), `apps/messenger` (Worker Service Binding, **zero Postgres connections**), `packages/ops` (direct Effect layer in Node/CLI).
- **Entrypoint:** `apps/api` authenticates the caller into an `Actor`, runs `@amerik/core`, and owns Hyperdrive (**max 5 connections**, query cache OFF).
- **Persistence:** Drizzle (`drizzle-orm/effect-postgres`) targeting Postgres schema `shop.*` on PlanetScale in prod and local Docker Postgres 17 in dev/CI.
- **No duplicate RPC families:** No separate `agent.*` RPC surface. Bot and Telegram admin use the same contract as Admin v5.

### Workspace Boundaries

| Path                 | Owns                                                                  | Blocked                                          |
| -------------------- | --------------------------------------------------------------------- | ------------------------------------------------ |
| `packages/contracts` | Branded IDs, Effect schemas, tagged errors, single `Api` RPC contract | DB, Alchemy, `cloudflare:*`                      |
| `packages/db`        | Drizzle `shop.*` schema, migrations, transactional `outbox`           | UI, HTTP routes                                  |
| `packages/core`      | Commerce decisions, 6 Effect services, external port interfaces       | Worker globals, Solid, React                     |
| `packages/ops`       | Catalog reconciliation, Meta spend, Zernio, read-only reports         | Production Workers cannot import `ops`           |
| `apps/api`           | `/rpc`, `/khan-sms`, `/qpay`, `/webhooks/tu`, crons                   | `ops` imports, inline commerce logic in handlers |
| `apps/web`           | Admin v5 (Mom's phone app + Owner Cockpit)                            | DB, Alchemy, direct `core` imports               |
| `apps/store`         | Solid 2 edge-SSR storefront for `amerikvitamin.mn`                    | DB, Alchemy, admin code                          |
| `apps/messenger`     | Four Durable Objects, customer bot, Telegram CodeMode tools           | Postgres clients, direct DB access               |
| `infra/`             | Alchemy stack composition from app resources                          | Runtime handlers                                 |
| `e2e/`               | End-to-end checks against real Postgres 17 with deterministic doubles | Production Workers, sleeps, wall clock           |

---

## 2. Strangler-Fig Rollout (Stages 0–3, PR-01 through PR-16)

Each stage ends when its Exit Gate passes. Cutovers in production are **serial**; Phase 3 builds run in **4 parallel worktrees**.

### Stage 0 — Contracts & Guardrails (`PR-01` to `PR-04`)

_Estimate: ~0.5 agent-day_

- **PR-01:** Replace `docs/plan/01-launch.md` with `docs/MASTER-PLAN.md`, add `docs/SCARS.md`, update `docs/COMMERCE-RULES.md` and stale doc pointers to match all 22 locked decisions.
- **PR-02:** Pin exact dependency versions (drop `khaan-client`, `@alchemy.run/drizzle`, `@informalsystems/quint`), switch to direct Drizzle, add 7 custom `amerik/*` lint rules, enable all 4 CI jobs (`Changes & static`, `Verify core`, `Verify UI`, `Policy & release` with `slop-ci`).
- **PR-03:** One-command `vp run dev` (Docker Postgres 17 + API + web; Vite dev server sets session cookie locally, zero Worker login bypass) and `vp run sync-dev-db` (`agent_ro` PII-scrubbed snapshot).
- **PR-04:** Expand-only schema v2.2 on `shop.*` (weights, product twins, `store_config`, delivery dispatches, `khan_bank_credit`, payment links, supplier data, bundles, waitlists, legacy lines, ad spend) + start `@amerik/core` with the synchronous order reducer.

> **Exit Gate 0:** One command starts a populated local shop without a login click. All four CI jobs pass, including 1,000 `fast-check` order sequences on real Postgres 17. Additive PlanetScale migration leaves vit-store serving orders untouched.

### Stage 1 — Mom Stops Writing (`PR-05` to `PR-08`, first priority)

_Estimate: ~2 agent-days_

- **PR-05:** Replace `4145` poller with `POST /khan-sms` for account `7435` (SQL `sha256` dedupe, strict 1-order auto-match, 2h forwarding-iPhone heartbeat 09:00–22:00 UB). Store signed `/pay/:order` links in Postgres. Write `capi.purchase` and WeSend SMS rows into `shop.outbox` in the same transaction.
- **PR-06:** TU Delivery v3.2 integration (`getMoney: 0` permanently, strip `AU-` prefix, Dalai v3.2 HMAC within 5 min, GREEN/YELLOW/RED zones + aimag cargo, unique `(order_id, fingerprint)` dispatch key) for every channel, plus a handoff for nearby orders the admin walks over.
- **PR-07:** Temporary 2-minute mirror copying live Messenger and site orders from `public.ecom_vit_order` to `shop.orders` so Mom packs in `/pack` before either sales channel moves.
- **PR-08:** Ship mobile-first **Admin v5** on Solid 2 + `@ui-sdk/solid` + Tailwind v4 (deleting `@pandacss/*`), defaulting to `Нарлаг цөцгий` with 5 switchable schemes. 3-step packing (`1 · Авах` → `2 · Уутлах` → `3 · Илгээх`), 11:00 UB countdown, `2/4` shortage display, 2-tap `Тавиур дээр алга` alert, Postgres-persisted packing ticks.

> **Exit Gate 1:** A ₮1 test via the iPhone Shortcut returns `200 OK`. Live matched transfers reach `to_ship`. Scenarios 01 and 04 pass. Mom packs for **two full days** without a single paper notebook entry.

### Stage 2 — Supply, Owner Cockpit & Messenger Bridge (`PR-09` to `PR-12`)

_Estimate: ~2 agent-days_

- **PR-09:** Reconcile ~142 missing SKUs (bringing `shop.products` to all 328 active SKUs), weigh tubs first, fill known costs, import `shop.legacy_order_lines` independently matching counts and ₮ totals.
- **PR-10:** `/arrivals` (Amazon/Eagleshine/iHerb batch receiving, required expiry date, quarantine, landed cost freeze, waitlist wake-up) + `/count` opening shelf count + Owner Cockpit (exceptions, daily profit, cash conversion cycle, Mom's minutes, 30d UB comparisons).
- **PR-11:** `packages/ops` jobs: 08:00 UB Telegram daily digest, weekly buy plan approval, Meta ad spend sync, Zernio analytics.
- **PR-12:** Keep Wrangler, `vit-store-messenger` Worker, and all 4 Durable Objects. Route backend calls through `BACKEND_MODE=legacy|v2` Service Binding (5-second rollback). Replay 145 eval cases. Move interactive Telegram admin to `@opencode/codemode` over `@amerik/core` RPC.

> **Exit Gate 2:** Scenario 02 matches every legacy count and tugrik (idempotent on double import). All 145 cases in Scenario 03 pass. Live Messenger messages write to `shop.*` via API. All 4 DOs retain state and rolling back to `legacy` takes 5 seconds.

### Stage 3 — Storefront & Decommission (`PR-13` to `PR-16`)

_Estimate: ~2 agent-days_

- **PR-13:** `apps/store` Solid 2 edge-SSR catalog: Postgres `pg_trgm` + `tsvector` + Mongolian↔English `searchSpellings`, bare `#FFFFFF` bottle images (`1600px` R2 + Cloudflare Image Transformations + `@unpic/core`), self-hosted variable Onest (`<50 KB`), 2-bottle `8% off` / 3-month `12% off` bundles, out-of-stock twins, WeSend waitlist, 21-day deposit pre-order, 301 redirect map.
- **PR-14:** 1-screen guest checkout (UB + aimag _замын унаа_, flat `7,000₮` delivery, 100% prepay only — zero COD), `/pay/:order` (FB-safe QPay apps, local logos, QR save, Copy `7435` + `execCommand` fallback, 2s polling on `visibilitychange`), signed `/order/:token`, 30-min abandoned checkout WeSend reminder (09:00–21:30 UB).
- **PR-15:** Ensure `apps/web` runs cleanly on Tailwind v4 + `@ui-sdk/solid` with the native 123-line Solid 2 `solid-effect.ts` bridge (no `@effect/atom-solid`). Flip DNS for `amerikvitamin.mn` and move QPay/TU/Zernio webhooks.
- **PR-16:** Drain `PaymentWatch` to zero, remove the 2-minute mirror and `VitStoreTrpcBackend`, adopt Messenger into Alchemy, retire the old Hyperdrive pool (freeing 12 PlanetScale connections), archive `vit-store` and `vit-playground`.

> **Exit Gate 3:** Scenario 05 passes at 390 px with zero View Transition errors. One repo deploys the entire shop against `shop.*`. Old pool releases 12 PlanetScale connections. Mom only packs.

---

## 3. Phase 3 Parallel Execution Map

After **Phase 1** (Stage 0 docs, CI, schema v2.2, `@amerik/core`) and **Phase 2** (API modules: `/khan-sms`, TU+COD delivery, 2-min mirror) merge, **freeze `packages/contracts` and `packages/db`**. Fan out across **4 zero-overlap worktrees simultaneously**:

| Parallel lane             | Owned path                  | Scope & PRs                                                                                                              |
| ------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Lane 1 · Admin v5         | `apps/web/`                 | PR-08 (Admin v5 core, Solid 2 + `@ui-sdk/solid` + Tailwind v4, 5 schemes) → PR-10 (`/arrivals`, `/count`, Owner Cockpit) |
| Lane 2 · Storefront SSR   | `apps/store/`               | PR-13 → PR-14 (Solid 2 edge-SSR catalog, bundles, twins/waitlist, 1-screen checkout, `/pay/:order`, 301s)                |
| Lane 3 · Messenger Bridge | `vit-store/apps/messenger/` | PR-12 (`BACKEND_MODE=legacy                                                                                              | v2` Service Binding, 4 DOs, 145 replay cases, Telegram CodeMode, 5s rollback) |
| Lane 4 · Catalog & Ops    | `packages/ops/`             | PR-09 → PR-11 (reconcile ~142 missing SKUs, legacy lines & costs, 08:00 Telegram brief, Meta & Zernio jobs)              |

**Cutovers stay serial by design:**

1. Admin v5 + Khan `7435` SMS + 2-day notebook-free soak
2. Messenger `BACKEND_MODE=v2`
3. Storefront DNS + retire old Hyperdrive

---

## 4. The 22 Locked Pre-Flight Decisions

Every decision below is **owner-locked**. Downstream PRs and parallel agents treat this ledger as law.

| #   | Area                              | Locked Rule                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01  | **COD stock deduction timing**    | Deduct when order enters `Савлах` (`ready_to_pack`), **NOT** on `shipped`. Prevents two buyers claiming the last bottle before the 11:00 dispatch cutoff.                                                                                                                                                                                                                                                                      |
| 02  | **Delivery fee (UB & aimag)**     | **Flat `7,000₮` on ALL deliveries** — both Ulaanbaatar and aimag (aimag parcels go to _замын унаа_). **No free delivery** threshold.                                                                                                                                                                                                                                                                                           |
| 03  | **Telegram order notifications**  | **ON** via `shop.outbox` for: Website paid orders, Messenger order creation (once items + address + phone captured), payment confirmations, unmatched Khan `7435` SMS, oversold stock (`stock < 0` crossing once), bot handoff/cancel/refund, forwarding iPhone silent `>2h` (09:00–22:00 UB), Mom packing shortage (`Тавиур дээр алга`), and 08:00 UB daily digest. **Silenced ONLY** for unpaid website abandoned checkouts. |
| 04  | **Restock waitlist**              | Auto-send via transactional `shop.outbox` when `/arrivals` moves a watched SKU `0 → >0` (idempotent per restock event).                                                                                                                                                                                                                                                                                                        |
| 05  | **Admin v5 default color scheme** | Default on first load: **`Нарлаг цөцгий`** (Soft Sunlit Cream). All 5 harmonized schemes stay live-switchable in `localStorage` (spec: `https://html.darjs.dev/admin-ops-v5`).                                                                                                                                                                                                                                                 |
| 06  | **Storefront checkout**           | **100% guest checkout** + signed `/pay/:order` and `/order/:token` links. No buyer accounts, no OTP SMS cost.                                                                                                                                                                                                                                                                                                                  |
| 07  | **Formal verification in CI**     | **Drop `@informalsystems/quint`.** Verify state invariants with 1,000 `fast-check` command sequences on real Postgres 17 + `bombadil` + Playwright.                                                                                                                                                                                                                                                                            |
| 08  | **Product search**                | Postgres `pg_trgm` + `tsvector` + ported Mongolian↔English `searchSpellings` map (`магни`↔`magnesium`, `д3`↔`d3`, `омега`↔`omega`, `б12`↔`b12`) boosted by 30d sales/clicks. Deletes Upstash Redis Search completely.                                                                                                                                                                                                          |
| 09  | **Channel & COD split**           | **Website (`Сайт`)** = 100% prepay (QPay + Khan `7435` SMS) → **TU Delivery (`getMoney: 0`)**. **Messenger** = pay later by bank transfer (`terms: cod`) → **TU Delivery (`getMoney: 0`)** even while unpaid. The admin may walk nearby orders over instead.                                                                                                                                                                   |
| 10  | **Khan `7435` SMS matching**      | Delete `4145` poller (`khaan-client`). iPhone Shortcut → `POST /khan-sms`, SQL `sha256` dedupe, strict unambiguous 1-order auto-match (exact balance + standalone order `#` or 8-digit phone, 14d before / 10m after), else `Холбогдоогүй` + Telegram alert. Late SMS attaches to Mom's manual payment without double-counting.                                                                                                |
| 11  | **Auto-cancel & refunds**         | Unpaid prepay `new` auto-cancels at **24h** (stock untouched). COD never auto-cancels. Late payment after cancel records money + manual refund owed. Editable until `shipped`; cancelling `paid` returns stock + manual refund (`Буцаасан`).                                                                                                                                                                                   |
| 12  | **Packing & TU batch**            | 3-step mobile-first flow (`1 · Авах` → `2 · Уутлах` → `3 · Илгээх` 1-tap TU batch + orders the admin walks over). **Postgres-persisted packing ticks** (`no-localstorage-ops-state` lint rule).                                                                                                                                                                                                                                |
| 13  | **Direct-from-card products**     | All 328 SKUs with smart views (`Анхаарах`, `Их зарагддаг`, `Бүгд 328`), inline `- / N / +` stock stepper, inline `±5,000₮` price + live margin `%`, 1-tap active toggle. Saving product **never** overwrites stock.                                                                                                                                                                                                            |
| 14  | **Admin roles & auth**            | Better Auth Google OAuth allowlist (`apps/api/src/auth.ts`), unified 5-tab mobile-first Admin v5. Mom signs in as `owner`, with the same full role as the owner; `packer` is for a hired packer, with destructive/config actions gated to `owner`. Vite dev-only session cookie locally (never a Worker login bypass).                                                                                                         |
| 15  | **Pricing, cost & bundles**       | Integer `₮`, landed cost frozen at receipt `(USD + weight-shared shipping) × FX`, unknown legacy cost = `null` (never `0`), `priceFromAmazon` rounded to `5,000₮` steps. Storefront bundles: 2-bottle `8% off`, 3-month `12% off`.                                                                                                                                                                                             |
| 16  | **Images, fonts & speed**         | `1600px` originals in R2 + Cloudflare Image Transformations + `@unpic/core` `srcset`, bare `#FFFFFF` bottle backgrounds, self-hosted variable **Onest** (`<50 KB`). JS `≤45 KB` gzip listing/PDP (`≤60 KB` checkout), Lighthouse Mobile `≥95`, p75 LCP `<2.0 s`.                                                                                                                                                               |
| 17  | **Caching & Postgres pool**       | **Never cache:** stock, checkout prices, `/pay/:order`, Admin reads. **Edge-cache:** storefront shelves, categories, static PDP body with synchronous writer purge. Hyperdrive cap **5**, query cache **OFF**. `agent_ro` (`max: 1`) for scripts.                                                                                                                                                                              |
| 18  | **Messenger bot bridge**          | Keep Wrangler Worker & 4 DOs through Stage 2; `BACKEND_MODE=legacy                                                                                                                                                                                                                                                                                                                                                             | v2` Service Binding (5s rollback); bot never marks paid or edits stock directly. Cancel/refund/ambiguous photo → immediate human handoff + Telegram ping. |
| 19  | **Telegram admin bot**            | `@opencode/codemode` over `@amerik/core` RPC for interactive Q&A and soft-confirmed actions (`ship_all`, stock paste with photos). Passive alerts stay on transactional `shop.outbox`.                                                                                                                                                                                                                                         |
| 20  | **PostHog & Axiom**               | PostHog proxied on own domain with `customer.id` UUID (never phone hash); server-side money events from Postgres ledger. Axiom structured JSON logs/traces/monitors. Zero `.catch(() => 0)`.                                                                                                                                                                                                                                   |
| 21  | **Local dev & prod safety**       | 1-command `vp run dev` (Docker Postgres 17 + API + web) and `vp run sync-dev-db` (`agent_ro` PII-scrubbed snapshot). Agents never mutate prod DB or deploy prod without explicit approval.                                                                                                                                                                                                                                     |
| 22  | **Parallel fan-out rule**         | Freeze `packages/contracts` and `packages/db` at end of Phase 2 for 4 disjoint Phase 3 lanes (`apps/web/`, `apps/store/`, `vit-store/apps/messenger/`, `packages/ops/`). Serial production cutovers.                                                                                                                                                                                                                           |

---

## 5. Four End-to-End User Journeys

### 1. Website Buyer (`Сайт` · 100% prepay · TU Delivery)

1. **Land (SSR):** Solid 2 edge-SSR renders bottle photo, live stock, and 2-bottle (8%) / 3-month (12%) bundles.
2. **Order (Guest):** 1-screen checkout — phone, UB district or aimag (_замын унаа_), delivery note, flat `7,000₮` fee. No signup wall, no COD.
3. **Pay (`/pay/:order`):** FB-safe ranked QPay bank apps, local logos, QR save, and 1-tap **Copy 7435** + order code.
4. **Confirm (Auto):** QPay callback or iPhone Shortcut `POST /khan-sms` clears balance, deducts stock, logs `capi.purchase`, and queues SMS confirmation.
5. **Ship (TU):** Enters Mom's `Савлах` queue → 1-tap TU batch (`getMoney: 0`) → TU webhook marks `delivered`.

- _Fallback:_ Bank deep link fails in FB WebView → Copy `7435` right below. Unpaid at 30 min → 1 WeSend nudge (09:00–21:30 UB). Unpaid at 24h → auto-cancel (stock untouched). Late transfer records refund owed.

### 2. Messenger COD Buyer (`Messenger` · pays by transfer · TU)

1. **Ask (DM):** Customer sends text or bottle screenshot on Facebook Messenger (`vit-store-messenger` DO thread).
2. **Quote (Bot):** Reads live stock & price over Service Binding, quotes bottle total + flat `7,000₮` delivery.
3. **Book (COD):** Once items + address + phone agree, bot creates `new` COD order (or optional Khan transfer) with `source: messenger_bot`.
4. **Hand off (TU):** Appears in Mom's `Савлах` with the amount still owed and goes out in the same TU batch (`getMoney: 0`), unless she chooses to walk it over.
5. **Settle (transfer):** The customer transfers to the shop's Khan account → matched from the bank SMS, or recorded with `Мөнгө бүртгэх` (balance `0₮`).

- _Fallback:_ Ambiguous bottle photo, cancel request, or angry customer → bot pauses immediately and pings Telegram. `BACKEND_MODE=legacy` rolls back in 5 seconds without losing DO state.

### 3. Mom on iPhone (Admin v5 · 390 px · Postgres ticks)

1. **Open (09:00):** Checks Home & `Савлах`, 11:00 UB TU countdown, outstanding bags, and any unmatched Khan SMS.
2. **Pick (`1 · Авах`):** Walks shelves once with aggregated SKU totals, large `#FFFFFF` bottle photos, and order codes. Ticks saved in Postgres.
3. **Bag (`2 · Уутлах`):** Taps each bottle photo into the bag, checks highlighted delivery note, hits `Уут бэлэн` (undoable, synced with iPad).
4. **TU (`3 · Илгээх`):** Reviews district summary, unticks holdbacks, taps `TU руу N илгээх` (TU v3.2, `getMoney: 0`).
5. **Nearby:** Marks the bags she will walk over with `Өөрсдөө` and hands them over herself.

- _Fallback:_ Only 2 bottles for 4 orders → Mom taps `Тавиур дээр алга` → Telegram alerts Owner; remaining 2 bags pause cleanly until `/arrivals` restocks them.

### 4. Owner & Arrival Day (Laptop 1280 px · Telegram · `/arrivals`)

1. **Brief (08:00):** Reads 1 Telegram morning digest: yesterday's paid revenue, real margin %, pending bags, low-stock velocity, Meta spend.
2. **Clear (Exceptions):** Links unmatched Khan SMS in 1 tap or replies to a bot handoff using split inspector view.
3. **Manage (`Бараа`):** Inline `- / N / +` stock stepper, `±5,000₮` price + live margin `%`, 1-tap visibility toggle. Saving product never overwrites stock.
4. **Receive (`/arrivals`):** Opens delivery burst batch, enters arrived counts & required expiry dates, reviews frozen landed cost & 5k-rounded suggested price.
5. **Live (Auto):** `Нөөцөд нэмэх` increments stock, purges edge cache, closes missing items, wakes waiting bags and triggers restock waitlist outbox rows.

- _Fallback:_ Forwarding iPhone misses its 2h heartbeat during 09:00–22:00 UB → immediate critical Telegram alert.

---

## 6. Notifications Matrix

Every outbound message is written to `shop.outbox` inside the same Postgres transaction as the state change with an idempotency key (`entity_id + event_type`). Rolled-back writes never ping; failed sends retry up to 50 times (~4h) before flagging Axiom.

| Event                             | Channel & Target    | Behavior & Guardrails                                                                                                        |
| --------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Unmatched Khan SMS                | Telegram · Admin    | **Always fires.** Amount, sender name, raw `утга`, 1-tap link to Admin `/payments`.                                          |
| Oversold / negative stock         | Telegram · Admin    | **Always fires once** when a move crosses `stock < 0` (never re-fires on returns while still negative).                      |
| Bot handoff / cancel / refund     | Telegram · Admin    | **Always fires.** Buyer name, issue summary, link to Messenger thread / Admin order.                                         |
| Forwarding iPhone silent          | Telegram · Admin    | **Critical alert** if no heartbeat ping for `>2h` during 09:00–22:00 UB.                                                     |
| Mom packing shortage              | Telegram · Owner    | **Always fires** when Mom taps `Тавиур дээр алга` on a SKU in `Савлах`.                                                      |
| Daily morning brief               | Telegram · Owner    | **08:00 UB once/day:** yesterday's paid revenue, margin, pending packs, low-stock fast movers, Meta spend.                   |
| Website paid / Payment confirmed  | Telegram · Admin    | **Always fires.** Short Mongolian confirmation with order `#`, channel, amount, and items when QPay or Khan `7435` confirms. |
| Messenger order created           | Telegram · Admin    | **Always fires** once Messenger captures items + address + phone and books the order (COD or transfer).                      |
| Unpaid website abandoned checkout | Telegram · Admin    | **Silenced** — never spams Telegram for unpaid website starts.                                                               |
| Payment confirmed                 | Buyer's own channel | 1 confirmation (WeSend SMS for Website, Messenger reply for Messenger) with order `#` and delivery window.                   |
| Dispatched to TU                  | None from us        | TU tells the customer itself.                                                                                                |
| Abandoned `/pay/:order`           | WeSend SMS          | 1 reminder at **30 min** if still unpaid; guarded by **09:00–21:30 UB quiet hours**.                                         |
| Restock waitlist                  | WeSend / Messenger  | **Auto-fires** when watched SKU crosses `0 → >0` in `/arrivals` (idempotent per restock).                                    |

---

## 7. Daily Hour-by-Hour Workflow (UB Time)

| Time (UB)    | Who              | What Happens                                                                                                                     |
| ------------ | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 08:00        | Owner · Telegram | Reads 1 morning digest (revenue, margin, carry-over parcels, low-stock fast movers, Meta spend).                                 |
| All day      | Website buyer    | 1-screen guest prepay checkout → `/pay/:order` (QPay or Khan `7435`) → auto-confirms into Mom's `Савлах`.                        |
| All day      | Messenger buyer  | Bot quotes & creates `new` order via `@amerik/core` (pays later by transfer) → enters Mom's `Савлах`.                            |
| 09:00–10:50  | Mom · iPhone     | Admin v5 `Савлах`: `1 · Авах` (SKU shelf totals) → `2 · Уутлах` (bagging ticks synced in Postgres).                              |
| 11:00 cutoff | Mom · iPhone     | `3 · Илгээх`: 1-tap `TU руу N захиалга илгээх` (every channel, `getMoney: 0`), minus the bags she walks over.                    |
| Evening      | TU               | TU webhook marks `delivered`. Unpaid orders wait for the customer's transfer.                                                    |
| Arrival day  | Mom & Owner      | `/arrivals` batch count → adjust `5,000₮`-step prices → `Нөөцөд нэмэх` updates stock, freezes landed cost, fires waitlist pings. |

---

## 8. E2E Verification Scenarios (01–05)

All 5 scenarios run in CI without sleeps or wall-clock time (`TestClock` + `Deferred`):

| #      | Scenario             | What Must Pass                                                                                                                                                                                                   |
| ------ | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **01** | API on Postgres 17   | Replay Khan `7435` credits, QPay callbacks, and TU retries. Verify balance, stock log, courier charge (`getMoney: 0`), payment after delivery, and `capi.purchase` in `shop.outbox`.                             |
| **02** | Legacy SQL import    | Compare counts and totals in `₮` separately for `orders` and `payments`. Import twice and confirm zero drift.                                                                                                    |
| **03** | Messenger simulation | Replay 145 eval cases with recorded model/HTTP responses, controlled clock, zero live network. Verify pauses, private notes, stale taps, prices, and duplicate orders.                                           |
| **04** | Mom's PWA at 390 px  | Carry a paid order across midnight, reload after picking, flag a shortage (`Тавиур дээр алга`), and dispatch a TU batch once. Assert zero horizontal overflow.                                                   |
| **05** | Storefront at 390 px | Checkout in a Facebook-style WebView. Force `deeplinkNoHandoff` and clipboard denial. Verify `Copy 7435` + `execCommand` fallback, payment detection on return, zero View Transition crashes, and zero overflow. |
