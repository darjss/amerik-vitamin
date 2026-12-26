# Relaunch checklist

The site was pulled from Search Console and the Facebook page went quiet while registration happens. Relaunch is when registration clears and marketing turns on. This is the day-of list.

## Before the day

- [ ] Mom is off manual duty: the bot is live, payments confirm themselves, dispatch is automatic, and the dashboard replaced the notebook. **Marketing never turns on before this.**
- [ ] Stock counted, and the opening inventory date is set.
- [ ] Wording follows [COMMERCE-RULES.md](COMMERCE-RULES.md#hard-lines), with registration or permit numbers on product pages once they exist.
- [x] Delivery fee locked at flat 7,000₮ on all UB and aimag (_замын унаа_) deliveries; no free delivery threshold. Stored in `shop.store_config`.
- [ ] The iPhone Shortcut posts bank SMS and its heartbeat to v2's API. Then set the `TELEGRAM_ALERTS_ENABLED` GitHub secret to `true` and redeploy. Until then v2 sends nothing to Telegram.
- [ ] The server components gate passed on a deployed Worker (see STACK.md).

## SEO

- [x] **301 map:** every old vit-store URL goes to its new URL in one hop and keeps its query string. That covers `/products/{slug}-{id}/`, old slugs, brand and category pages, their numbered pages, and the old basket, account and payment pages. An old product with no page in the new store, and `/black-friday/`, stay 404.
- [x] A database-driven `sitemap.xml` with only canonical, indexable URLs. `lastmod` is `products.page_changed_at`, which a database trigger moves only when something the page shows changes. A restock from 4 to 9 does not move it, a sell-out does.
- [ ] The same sitemap for each brand site.
- [x] Product JSON-LD: name, image, brand, `gtin`, offer with price and availability, shipping and return details. Organization logo as PNG.
- [ ] Canonicals: brand-site products are canonical on the brand site, and amerikvitamin.mn points to them.
- [ ] OG images are PNG, not SVG, and cacheable.
- [ ] `robots.txt` per host points to that host's sitemap.
- [ ] Check that `https://amerikvitamin.mn/` answers without `X-Robots-Tag`. There is nothing to remove by hand: `apps/store/src/middleware.ts` sends `noindex` on every host except `amerikvitamin.mn`, so it stops by itself on the real domain. The dashboard (`apps/web/src/middleware.ts`) keeps its `noindex` for good.

## Moving the store to amerikvitamin.mn

Three settings hold the store's address. Change them together, then deploy the stack and the bot:

- [ ] `storeBetaHost` in `apps/api/infra/stage.ts`: the domain the store Worker answers on.
- [ ] `STORE_PUBLIC_URL`: the address in SMS links and the one the API purges the cache on. When unset it follows `storeBetaHost`, and `deploy.yml` does not set it.
- [ ] `STORE_URL` for the bot (`apps/bot/infra/worker.ts`): the address in Messenger links.

Keep `beta.amerikvitamin.mn` answering with a 301 to the same path on `amerikvitamin.mn`. Payment and order links already sent by SMS point at it.

## Search Console

- [ ] Cancel the temporary removals on amerikvitamin.mn.
- [ ] Add naturebell.mn and microingredients.mn as properties.
- [ ] Submit each sitemap. Request indexing for the home page and top products.
- [ ] Watch coverage for a week: 404s, redirect chains, "duplicate without canonical."

## Meta

- [ ] Main page and pilot page connected in Zernio, with comment-to-DM automations live.
- [ ] Instagram accounts connected.
- [ ] The first week of creatives approved and scheduled.
- [ ] Boost budget set by my girlfriend, spent only on posts that already sold.

## After

- [ ] Daily for 2 weeks: orders by source, bot handoff rate, unmatched payments, stockouts.
- [ ] Weekly: orders per creative, conversations to orders, first reply time.
