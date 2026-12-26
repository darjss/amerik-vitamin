# Stack

Versions live in package manifests. This file says why, and what to watch.

Beta and RC are fine here. Pin them exactly, and track the newest release past the release age.

## Shape

```text
apps/api             Effect RPC, /health, webhooks (QPay, tu-delivery, Telegram), cron (Khaan, auto-cancel, morning brief)
apps/web             Solid 2 start: mom's dashboard now, the three storefronts later, keyed by hostname
apps/bot             the Messenger bot: webhook + one `CustomerChat` Durable Object per customer (not deployed yet)
packages/contracts   the Api RpcGroup and its tagged errors
packages/db          drizzle schema (Postgres schema `shop`), migrations, the Database service
infra                Alchemy stack `amerik-vitamin`
```

- **`apps/web` reaches `apps/api` through a service binding,** the same shape as tranzfer2. SSR calls the binding directly. The browser posts to `/rpc` on the web Worker, which forwards it.
- **Workers Cache purges only hit the Worker that calls them.** So `apps/api` tells `apps/web` to purge, over a binding, and `apps/web` purges itself.
- **Layout.** The workspace follows tranzfer2 (vp, pnpm catalogs, `apps/*`, `packages/*`, `infra`). The API's split into domain code in `src` and Cloudflare resources in `infra`, and everything about Postgres, Hyperdrive and Docker, follow executor (`apps/hosted/cloud`). Details in [STRUCTURE.md](STRUCTURE.md).

## Database (decided)

- **One database:** the existing PlanetScale Postgres that vit-store uses. v2 tables live in the Postgres schema `shop`, next to `ecom_vit_*` in `public`. The old tables get dropped after cutover. `drizzle.config.ts` sets `schemaFilter: ["shop"]`, so drizzle-kit never diffs them.
- **No PlanetScale branches.** They cost money. Alchemy never provisions a PlanetScale database or branch. Dev and tests run on local Postgres in Docker, which `vp run dev` starts. Only `main` deploys to prod.
- **Workers reach it through Hyperdrive.** Production uses the `PLANETSCALE_*` origin with `verify-full` and an uploaded ISRG Root X1 certificate. Dev points Hyperdrive at the Docker Postgres from `DATABASE_URL`. The precedents are `~/dev/tranzfer2-references/apps/executor/apps/hosted/cloud/src/infrastructure/database.ts` and `~/dev/tranzfer2-references/apps/t3code/infra/relay`. tranzfer2 itself runs on D1, so copy its Worker and RPC shape, not its database code.
- **Migrations.** `vp run migrate` applies `packages/db/migrations` to `DATABASE_URL`, with the journal in `shop.migrations`. A production deploy runs the same script through a `Command.Exec` resource, and the Hyperdrive connection depends on it.
- **Transactions** go through `transaction` from `@amerik/db`, which wraps `db.$client.withTransaction`. There is no D1-style batch.

## Images (decided)

- **Product photos live in v2's own R2 bucket, `ProductImages`, served at `img.amerikvitamin.mn`** (`apps/api/infra/images.ts`). Nothing is copied from vit-store's bucket or `cdn.amerikvitamin.mn`. The hostname has no "v2" in it, so the URLs stored in `products.images` outlive the cutover. Only production attaches the domain, and the bucket is retained on destroy.
- **A dev bucket has no domain.** Dev photo URLs are `/img/<key>` paths; the web Worker forwards them to the API's `/img/*` route, which reads the bucket binding.

## New products (decided)

- **An Amazon link or a bottle photo becomes a filled-in form through the `ProductDraft` Cloudflare Workflow** (`apps/api/src/drafts.ts`). Each step is a Workflow step, so Cloudflare stores its result and retries it: read the photo, find the Amazon listing, fill the fields, write the Mongolian copy, keep the product photos. The run's output is the draft; Cloudflare keeps it 30 days. The run touches no database, so the alchemy beta's missing per-step database scope doesn't matter. Only `createProduct`, after she confirms, writes.
- **Firecrawl v2 REST, not its SDK.** The SDK pulls in axios and zod 3. `apps/api/src/firecrawl.ts` calls `/v2/scrape` through Effect's `HttpClient`: the `product` format (1 credit) gives title, brand, price and the full-size gallery, and a `json` format reads the supplement facts. Amazon's own search page, read with a `json` format, finds listings for a photo.
- **The models are gpt-6-luna (fields, photo picks) and gpt-6-sol (Mongolian copy)** on the owner's CLIProxyAPI behind a Cloudflare tunnel, with a key of its own. Secrets: `MODEL_BASE_URL`, `MODEL_API_KEY`, `FIRECRAWL_API_KEY`.
- **The copy can't make health claims.** A banned-word check sends it back once; a second hit reaches her as a note on the form.

## Now

Exact versions live in the `pnpm-workspace.yaml` catalog. This table says why each tool is here and what to watch when bumping it.

| Tool                                      | Why, and what to watch                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| vite-plus (`vp`)                          | One CLI for install, dev, build, lint, format. The catalog's `vite` alias must match its `vite-plus-core` version                                                                                                                                                                                                   |
| pnpm                                      | Workspace catalogs, same as tranzfer2                                                                                                                                                                                                                                                                               |
| typescript                                | Native compiler. Stable releases only, never the nightly `-dev` builds                                                                                                                                                                                                                                              |
| effect, `@effect/*`                       | RPC contracts with tagged errors, services, config. Bump `effect`, `@effect/sql-pg`, `@effect/platform-node` and `@effect/vitest` together                                                                                                                                                                          |
| drizzle-orm, drizzle-kit                  | Effect-native Drizzle 1.0 rc. Only commit-tagged builds exist, so pick the newest `1.0.0-rc.*` past the release age                                                                                                                                                                                                 |
| alchemy, `@alchemy.run/*`                 | Stages (prod plus local dev), Hyperdrive, Docker, Command. Bump `alchemy` and every `@alchemy.run/*` package together. The Cloudflare state store is shared with other projects on this machine, so stay on a release whose store version matches theirs, and never let plan or deploy downgrade the store (PR #31) |
| solid-js, @solidjs/web                    | Solid 2 rc. Bump together                                                                                                                                                                                                                                                                                           |
| @solidjs/vite-plugin                      | Start mode: generated entries, SSR, server functions. next.48 changed middleware to `(event, next)`, so `apps/web/src/middleware.ts` adapts it for filesystem-routing 0.4.0. Drop the adapter when filesystem-routing takes the event                                                                               |
| @solidjs/router, filesystem-routing       | Router 2 and its file routes                                                                                                                                                                                                                                                                                        |
| @cloudflare/vite-plugin                   | Builds the web Worker. Alchemy injects its own copy in dev and deploy. Stay on the 1.x line, not the 2.0 beta snapshots                                                                                                                                                                                             |
| vitest, @effect/vitest                    | Tests. vitest must equal the copy bundled in vite-plus                                                                                                                                                                                                                                                              |
| oxlint, @oxlint/plugins                   | Must equal the oxlint vite-plus runs, or anti-slop's plugin API breaks                                                                                                                                                                                                                                              |
| @effect/tsgo                              | Effect diagnostics in `vp check`. `prepare` runs `effect-tsgo patch --oxlint` on every install                                                                                                                                                                                                                      |
| eslint-plugin-solid                       | Solid v2-strict rules on `apps/web`                                                                                                                                                                                                                                                                                 |
| khaan-client                              | **DELETED (PR-01 / PR-02).** Replaced by iPhone Shortcut posting account `7435` credits to `POST /khan-sms` with SQL `sha256` dedupe. The `4145` poller missed 136 of 137 transfers ([SCARS.md](SCARS.md#scar-01--only-1-of-137-bank-transfers-matched))                                                            |
| better-auth, @better-auth/drizzle-adapter | Google sign-in only, allowlist (`apps/api/src/auth.ts`), unified 5-tab Admin v5. Mom signs in as `owner`; `packer` is for a hired packer, with destructive/config actions gated to `owner`. Kept directly (not `@alchemy.run/better-auth`) so `drizzle-orm` stays on `1.0.0-rc.6` (PR #9; updated PR-01)            |

**After any bump,** run `vp check --quiet`, `vp run test` and `vp run -r build`, then boot `vp run dev` and load the home page. A typecheck and build passed through the next.49 middleware break.

`effect`, `@effect/sql-pg`, `@effect/platform-node`, `@cloudflare/workers-types`, `vitest` and `typescript` are pnpm `overrides` to their catalog version. Without that, peers resolve to stale copies: drizzle-orm installs twice and breaks types between `@amerik/db` and alchemy, and a second vitest splits the test runner.

## Lint

`lint.config.ts` is the one lint config. Every rule is at error and a warning fails `vp check`, so there is no warning baseline. It runs oxlint's defaults plus:

- [anti-slop](https://github.com/dmmulroy/anti-slop), vendored in `tools/oxlint/anti-slop` with its Effect rules. The copy is ours: change rules there and record the change in its `UPSTREAM.md`.
- The `amerik` plugin in `tools/oxlint/anti-slop/amerik`, this repo's own rules: `no-sql-template`, `one-clock`, `no-string-id` and `no-silent-ignore` (plus 7 planned in PR-02: `no-rpc-permission-bypass`, `no-localstorage-ops-state`, `no-hardcoded-store-config`, `no-client-only-payment`, `no-wall-clock-or-sleep-in-tests`, `prefer-catch-tags`, `prefer-effect-fn`). Each rule has one RuleTester test beside it, run by `vp run test`.
- effect-tsgo's `antipattern` and `correctness` presets on all code in `apps`, `packages` and `infra`, so Effect 3 names fail wherever they appear.
- eslint-plugin-solid v2-strict on `apps/web`.
- `max-lines` 600 per file.
- Import boundaries: `apps/web` and `packages/contracts` never import the database or Alchemy, and `apps/api/infra` never imports `apps/api/src`.

Ultracite is out on purpose. Its generic TypeScript rules fight Effect idioms.

## Planned

| Tool                     | Why                                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| Cloudflare Workers Cache | The only cache. `Cache-Control` + `Cache-Tag`, purge on product edit                              |
| Zernio                   | Messenger, posts, reels, comment-to-DM, analytics                                                 |
| Remotion                 | Reels rendered from catalog data on a cron outside Workers. Check the license for small companies |
| postal-mime              | Parse Amazon emails in the `email()` handler                                                      |

## UI (updated PR-01 — locked Admin v5 & Storefront stack)

Supersedes the earlier 2026-10-18 Panda + `terracotta` spike. `@pandacss/*` is deleted in Stage 1 (PR-08) when `apps/web` ships the mobile-first Admin v5.

| Package                                                | Use                                                                                                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tailwindcss` + `@tailwindcss/vite`                    | Styling for Admin v5 (`apps/web`) and Storefront (`apps/store`). Default Admin v5 color scheme: `Нарлаг цөцгий` (5 switchable schemes in `localStorage`) |
| `@ui-sdk/solid`                                        | solid-ui v2 controls (verified in Admin v5)                                                                                                              |
| Native `solid-effect.ts` bridge                        | 123-line Solid 2 bridge for Effect RPC reads (drops `@effect/atom-solid`)                                                                                |
| Variable Onest (`<50 KB`, self-hosted)                 | Full `ө`, `ү`, `₮` glyph coverage                                                                                                                        |
| Postgres `pg_trgm` + `tsvector`                        | Search + ported Mongolian↔English `searchSpellings` map (deletes Upstash Redis Search)                                                                   |
| R2 + Cloudflare Image Transformations + `@unpic/core`  | `1600px` originals, bare `#FFFFFF` bottle backgrounds                                                                                                    |
| `fast-check` + `@antithesishq/bombadil` + `playwright` | Verification stack (`@informalsystems/quint` dropped)                                                                                                    |

**Deleted / kept out:** `khaan-client`, `@alchemy.run/drizzle`, `astro` / `@astrojs/*` / `starwind`, `@trpc/*` / `superjson` / `hono` / `ky`, `valibot` / `@formisch/solid`, `@upstash/*` / Cloudflare KV, `@pandacss/*`, `@informalsystems/quint`.

## Messenger is ported as Effect code (decided)

`apps/bot` ports the behaviour of vit-store's `apps/messenger` (see [LEGACY.md](LEGACY.md)), not its code. Pi Durable (`@earendil-works/pi-durable`, run through `agents`' `PiHarness`) replaces its queue, retries and crash recovery. Everything around Pi is Effect: services and layers, tagged errors, webhooks decoded with Schema, `HttpClient` for Zernio.

- **Postgres holds what matters.** Messages, baskets, orders and who drives the chat live behind `apps/api`. The Durable Object's storage is only the bot's memory: if Pi can't open it, the bot drops it and starts again from the stored messages.
- **Effects carry their id.** Tools are `replay: "safe"` and derive their operation id from the chat, the tool, Pi's task id and an id for the bot's memory, because Pi counts its tasks from the start again in a rebuilt memory. The API refuses a repeated id, and Zernio gets the same id as `Idempotency-Key` (kept 24 hours).
- **A send that may have landed is never repeated.** The bot looks for it in the Messenger thread, then marks it uncertain and tells mom.
- **Button taps and a plain yes run code, not the model.**
- Import pi-ai through its subpaths. The package root crashes in a deployed Worker.

## Alchemy gate

Alchemy stays only if it proves deploy, migrations, secrets and rollback on prod. Any failure means wrangler plus drizzle-kit migrations, and nothing else changes.

Deploy and migrations passed on 2026-10-18: the first production deploy created `shop` on PlanetScale and left the vit-store tables' row counts unchanged. Secrets and rollback are still unproven. Every later plan shows `Migrations`, `Postgres` and `Api` as updates, because `Migrations` runs on every deploy and the plan can't know its hash in advance.

The production web Worker serves `v2.amerikvitamin.mn` and the API Worker `api-v2.amerikvitamin.mn`, where QPay's callback lands. vit-store keeps the apex and its other subdomains until cutover. (PR #8)

The API Worker's secrets (`QPAY_*`, `KHAAN_*`, `TELEGRAM_ADMIN_*`) are `Config` reads in its init, which Alchemy binds as secret text at deploy. The production plan lists all ten as redacted additions; whether they arrive in the deployed Worker is the secrets half of this gate. (PR #8)

## Gaps on Solid 2

- **TanStack Table and TanStack Form don't work on Solid 2.** They import `mergeProps` and `batch`, which were removed. Wrap `@tanstack/table-core` with a store. Forms are under [UI](#ui-decided-2026-10-18).
- **Chart wrappers are Solid 1 only.** Use uplot or echarts directly through a ref.
- **`@astrojs/solid-js` doesn't support Solid 2,** so there's no Astro.

## Rules worth remembering

- **Server components** (`serverFunctions: { components: true }`) are experimental, outside 2.0's stability guarantees. Before a storefront depends on them, a deployed Worker has to pass:
  - correct status codes and single-hop 301s
  - canonical, meta and JSON-LD in the rendered HTML
  - a sitemap per host
  - a cache HIT, then a purge, then a MISS

  If it fails, use plain SSR. The owner's DUND demo already ran them on a Worker: Lighthouse mobile 90 to 93, with 180 to 269ms of blocking time as the weak spot.

- **Cached documents carry zero user data.** Anything that touches a session sends `no-store`.
- **The prerenderer runs in Node without bindings,** and static assets can't vary by host. Anything multi-domain gets SSR plus the edge cache.

## Check before relying on

- Does Zernio publish Facebook **Reels**, or just Facebook videos? Instagram Reels are confirmed.
- Amazon's multi-item add-to-cart URL for the prefilled reorder cart.
