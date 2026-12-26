# Commerce rules

Basic on purpose. A shop doing 20 to 100 orders a day runs on plain statuses, one stock function, and a human for anything weird. Every rule below matches the 22 locked decisions in [MASTER-PLAN.md](MASTER-PLAN.md#4-the-22-locked-pre-flight-decisions) and the production invariants in [SCARS.md](SCARS.md).

## Order status

```text
prepay:  new → paid → ready_to_pack (Савлах) → shipped → delivered
COD:     new → ready_to_pack (Савлах) → shipped → delivered
cancel:  from new, paid, or ready_to_pack. Never after shipped.
```

- **new**: placed. Stock hasn't moved.
- **paid**: money covers the total (prepay orders). Ready to pack (`Савлах`).
- **ready_to_pack (`Савлах`)**: queued in Mom's packing flow. Stock has moved for both prepay and COD orders.
- **shipped**: handed to TU Delivery (`getMoney: 0`, every channel, paid or not), walked over by the shop itself (`Өөрсдөө өгөх`), or picked up.
- **delivered**: the TU Delivery v3.2 webhook marks it delivered, or a person does. An unpaid order can be delivered and still owe money. Pickup and walk-in orders go straight from shipped to delivered.
- **cancelled**: didn't happen.

**Channel & payment terms split:**

- **Website (`Сайт`)** = **100% prepay only** (QPay + Khan `7435` SMS) → shipped via **TU Delivery (`getMoney: 0`)**. TU drivers never collect cash.
- **Messenger** = **pay later by default** (stored as `terms: cod`) → shipped via **TU Delivery (`getMoney: 0`)** even while unpaid. The customer transfers the money to the shop, and the order keeps its balance until the transfer is matched or recorded.
- **Nearby orders:** there is no separate courier. The admin may choose to walk an order over (`Өөрсдөө өгөх`); it never goes to TU.
- **Manual / phone / walk-in orders** can be COD or prepay.

**Checkout:** **100% guest checkout** on the storefront with signed `/pay/:order` and `/order/:token` links. `/order-tracking` also opens an order from its number plus the phone it was placed with. A mismatch gives one answer that never says which part was wrong, and Cloudflare rate limits the tries. No buyer accounts, no OTP login.

**Auto-cancel:** unpaid prepay orders still `new` after `store_config.auto_cancel_prepay_hours` (**24 hours**) get cancelled, but only after QPay answers that nothing was paid. If QPay is down, the order waits for the next run. Stock never moved, so it's harmless. An unmatched bank transfer that names the order or its customer's phone also holds the order. **COD orders never auto-cancel**, and neither do orders mirrored from vit-store, whose invoices this API cannot check.

**Status only moves forward**, with two exceptions. Changing the items of a `ready_to_pack` order puts it back in the packing queue (see Editing an order). And when TU cancels a parcel, its `shipped` order goes back to `ready_to_pack` and Telegram gets a message. The stock stays out until someone sends the order again or cancels it. Whether an order is paid up is its **balance**, not its status (see Payments).

**TU sends:**

- **One order never stops a batch.** Each order TU can't take is refused on its own, with its reason, and the rest go.
- **What TU says beats a release.** When a released or cancelled send turns out to be with TU after all, the order becomes `shipped`, a second send is refused and Telegram gets a message. If the order was already cancelled or sent another way, its status stays and Telegram warns of a second parcel.
- **A late event never undoes TU's own cancel.** After TU cancels a parcel, an event for the same parcel counts only if its `updatedAt` is later than the last one heard, or if it says `delivered` and carries no older time. A new send is a new parcel and is followed on its own.
- **Zone:** the one chosen at checkout, or a guess from whole words in the address. Changing the address drops the checkout zone. The packing screen shows the zone TU gets.

## Stock

- **Stock deducts when an order enters `Савлах` (`ready_to_pack`)**, for both prepay (on payment confirmation) and COD (when queued to pack) — **never** delayed until `shipped`. This prevents two buyers from claiming the last bottle before the 11:00 UB dispatch cutoff.
- **Stock goes back up when a `paid` or `ready_to_pack` order is cancelled** (once stock has moved).
- **Stock goes up when a shipment is received in `/arrivals`.**
- **Counts are corrected by hand with a reason.** Opening counts in `/count` are corrections too.
- **A count is what stands on the shelf, sold bottles included.** The system takes off the bottles that have left stock but not the shelf: 10 on the shelf with 3 sold and unpacked leaves 7 to sell. The count screens start from that same shelf number (10), so saving without a change moves nothing.
  - Prepay leaves stock at `paid`. Its bottles are on the shelf until they are ticked as picked or bagged, so unticked ones are taken off the count.
  - Pay-later leaves stock at `ready_to_pack`, when it is already in a bag. Before that it is `new`, its bottles are still in stock, and nothing is taken off. One sent back to `new` by an item change has already left stock, so its unpicked bottles are taken off.
- **The `-` and `+` steppers in the product list change stock by one** (`adjustStock`), never below zero. They are not a shelf count.
- **Saving product details never overwrites live stock.** Stock changes only through inline `- / N / +` steppers, receipts, counts, or order moves.
- **One function moves stock.** Every move writes a `stock_log` line: product, change, reason, the order or receipt, who, when.
- **Stock can go negative.** The order still goes through, and Telegram gets one ping: "oversold, or the count is wrong." Negative stock is a signal to count, never a reason to block a paid order. The ping fires once when a move crosses `stock < 0`, never again on returns while still negative.
- **Restock waitlist:** when an arrival, a count or the `+` stepper moves a watched SKU from `0 → >0`, the transactional outbox automatically notifies waitlisted buyers (idempotent per restock event).
- **Packing ticks live in Postgres**, never in `localStorage` (`amerik/no-localstorage-ops-state`), so Mom's iPhone and iPad stay synced across midnight.

## Payments

- **Balance = order total minus the sum of its payments.** The dashboard shows it whenever it isn't zero: "owes 20,000₮" or "refund 15,000₮".
- **Pressing order twice makes one order.** Checkout sends an `orderKey` with the order. The same key with the same details returns the first order; changed details make a new one. The key is stored only as a hash (`orders.placement_key`, unique).
- **Nobody pays a total they did not see.** Checkout sends the total it showed as `expectedTotal`. A different total fails with `PriceChanged` and places nothing.
- **A `new` prepay order becomes `paid` (and enters `Савлах`) when its balance reaches zero or below**, from a payment or from an edit that lowers the total.
- **Money is recorded whatever the status.** A QPay or Khan `7435` payment that lands after auto-cancel still happened. It shows on the cancelled order as a refund owed. Every payment on a cancelled order, or above the total, pings Telegram once.
- **An auto-cancelled order that received money can be reopened** by the owner (`reopenOrder`). It is refused while stock is short. When the money covers the total the order becomes `paid` and stock leaves once. Orders cancelled by a person stay cancelled.
- **A manual payment carries its own id from the dashboard**, so sending it again after a lost answer records it once.
- **A refund can't exceed what the order was paid.**
- **Every payment has a method:** `qpay`, `transfer`, or `cash`.
- **A provider transaction is counted once.** QPay payment IDs and Khan `7435` SMS `sha256` fingerprints are stored and unique in SQL. Cash payments have none.
- **Khan `7435` SMS matching (replaces deleted `4145` poller `khaan-client`):**
  - The forwarding iPhone Shortcut posts `{ "text": "<the SMS>" }` to `POST /khan-sms`. Khan writes `Tany 5***4145 dansand ORLOGO:227,000.00MNT orj ULDEGDEL:227,015.88MNT bolloo.Utga:88489496`.
  - Deduplicated in SQL by unique `khan_bank_credit.sha256`, a hash of the account, amount, balance after and description. Two equal transfers differ by their balance; a repeated SMS does not.
  - Auto-matches **only when exactly one open order fits**: exact remaining balance AND standalone order number (`10234` doesn't match inside `102345`) or customer's 8-digit phone in the description, placed from 14 days before the transfer to 10 minutes after it (never cancelled orders). An order number in the description wins over a phone. A customer's settled orders, or ones with another balance, don't make the phone ambiguous.
  - Everything else (short, over, zero matches, two matches, generic note) stays unmatched in `Холбогдоогүй` and triggers a Telegram alert. There it can be assigned by hand to any order that still owes money, or to one auto-cancelled in the last 14 days.
  - Only incoming whole-tugrik transfers are stored. A fractional credit (e.g. interest) or a credit SMS in another format triggers a Telegram alert. Debits and other accounts are only logged.
- **Marked paid by hand, then the bank SMS shows up.** If Mom marks an order paid from a screenshot (a `transfer` payment with no provider ref) and the Khan `7435` SMS arrives later with the order's number/phone and same amount, the SMS attaches its fingerprint to her manual payment. It never double-counts.
- **QPay counts what QPay says was paid.** The callback body is never trusted: re-check the order's invoices directly with QPay and record each `PAID` payment for QPay's amount. On `visibilitychange`, `/pay/:order` polls every 2 seconds for 1 minute. Cron re-checks every recent invoice, paid ones too, in case a callback never arrives: every 5 minutes for 2 hours, then hourly until 96 hours, a day past auto-cancel.
- **Meta CAPI Purchase attribution:** `PaymentService.confirm` writes `capi.purchase` to `shop.outbox` in the **same Postgres transaction** when an order's balance clears — covering QPay, Khan `7435` SMS, and COD cash collections recorded via `/courier`.
- **Refunds are manual.** Customers can't cancel from the storefront. The bot can cancel an unshipped order from the same chat when the customer asks, also one mom closed there, and every such cancel pings Telegram with the amount to refund. Cancelling a paid order returns stock and shows "refund X₮". Mom/Owner sends money back manually, then taps `Буцаасан`, recording a negative payment.

## Messenger chats

- **A message counts once.** `chat_messages` is unique on the chat and the Messenger event id.
- **Mom keeps a chat for 5 minutes after her last message, 20 while she is closing a sale.** Then the bot takes it back and answers whoever waits. She is closing a sale when she or the customer wrote a phone number from 30 minutes before her last message until the bot's next one. `nextStep` in `packages/core` is the only place that decides.
- **The bot reserves a send before it sends.** One operation id gets one reservation, and none while mom has the chat.
- **One operation id makes one chat order**, from the chat's saved basket, at the total the customer agreed to. A different total, or a product that is short, saves nothing and returns the new total.
- **A sale mom closed is saved by the bot, at her price and delivery fee, also at zero stock.** `sales.ts` in `apps/bot` reads a chat she wrote in once it is no longer hers, before it answers anyone there. The API accepts such a sale only in a chat she has written in, and its `placed` event keeps the shop's prices as `before` and hers as `after`. The customer hears nothing, Telegram tells her what was saved.
- **An unclear sale isn't saved.** Product, quantity, phone, address, or a total that doesn't match the items or is more than 20% off the shop's prices: Telegram tells her what is missing, and the chat is read again when someone writes the answer there.
- **One sale is one order.** The same phone with the same total or a shared product, from 3 days before she agreed, counts as the same sale. Changes and cancellations she makes later in the chat go to Telegram, and she makes them in the dashboard. When the customer asks the bot itself to cancel, it does, as with its own orders.
- **An address the courier doesn't serve gets one warning before the summary** (summer-house areas, Налайх, Багануур and the like). The customer can write another address, choose the countryside bus or keep the address. The places are `UNSERVED_KEYWORDS` in `delivery-zone.ts`.
- **The bot reaches an order only through its own chat** (`orders.chat_id`).
- **A handoff gets one reminder.** If mom hasn't written in the chat 15 minutes after it, Telegram repeats the note once, 09:00–21:00 UB only.
- **Mom hears about a product a customer wanted and couldn't get**, once per product per chat. The customer is promised nothing.

## Notifications (`shop.outbox`)

Every outbound message is written to `shop.outbox` inside the **same Postgres transaction** as the state change, with an idempotency key (`entity_id + event_type`). Rolled-back writes never ping. Failed sends retry up to 50 times (~4h), after newer messages. Without a provider key a message stays unsent and is not tried. Customer SMS is sent within 24 hours or not at all; restock SMS and Meta purchases within 7 days. The morning digest counts yesterday's unsent SMS and Meta purchases.

**Telegram (Admin / Owner):**

- **ON:** Website paid orders, Messenger order creation (once items + address + phone are captured), payment confirmations, unmatched Khan `7435` SMS, oversold stock (`stock < 0` crossing once), bot handoff/cancel/refund, a parcel TU cancels or turns out to have, forwarding iPhone silent `>2h` (09:00–22:00 UB), Mom packing shortage (`Тавиур дээр алга`), and the 08:00 UB daily morning digest.
- **Silenced:** unpaid website abandoned checkouts.

**Customer (WeSend SMS / Messenger):**

- **Payment confirmed:** 1 message on the buyer's own channel with order `#` and delivery date, sent at once at any hour. The date comes from the payment time and the cutoff, and is left out once it has passed. Website orders get it by SMS with the signed `/order` link.
- **Dispatched:** nothing from us. TU tells the customer itself.
- **Abandoned `/pay/:order`:** 1 WeSend SMS reminder at **30 min** if still unpaid, guarded by **09:00–21:30 UB quiet hours**, with the signed `/pay` link. An unsent reminder is withdrawn when the order is paid or cancelled, and checked again right before sending.
- **Restock waitlist:** auto-fires when watched SKU crosses `0 → >0` in an arrival, a count or the `+` stepper, with the product link.

## Editing an order

- **Allowed until `shipped`.**
- **Stock already moved?** It adjusts by the difference. Add a bottle → stock down 1. Remove one → stock up 1.
- **The total changed?** The balance shows what's owed or what to refund.
- **Items changed?** The bag is checked again. A `ready_to_pack` order goes back to `paid` (`new` for COD) and every bag tick is cleared. Its stock stays out, so bagging it again takes nothing more. Bottles already off the shelf stay counted as picked. Changing only the phone, address, note or fee leaves the bag as it was.

## Products & search

- **A product is one SKU.** "NatureBell D3+K2 240" and "NatureBell D3+K2 120" are two products, no variants table.
- **Archive products, never delete them.** Old orders point at them.
- **Slugs change with a 301.** Every old slug stays in `slug_history`.
- **Search:** Postgres only. Every word a customer may type is a row in `shop.search_terms` that points to one ingredient, brand, form or need. `products.topics` lists what a product is about, main ingredient first; a trigger fills it from the product name. A search keeps products that match every word, then ranks by ingredient position, amount and 30-day sales, with sold-out products last. Something we don't sell returns nothing. Need words (`элэг`, `нойр`) only pick ingredients and never appear on the site. A row of kind `product` is one product's own shelf name: a search that is exactly those words, in any order, puts that product first. `nameProduct` saves these, never a migration.
- **Search score:** `apps/api/src/domain/search-eval.json` holds real customer searches with their right answers. CI fails when a search that worked stops working.

## Prices, delivery fee, and bundles

- **Prices are whole integers in `₮`.** Supplier prices are integers in USD cents, with the FX rate stored on the supplier order.
- **Delivery fee:** **flat `7,000₮` for website orders and `5,000₮` for orders from a Messenger chat** — both Ulaanbaatar and aimag (aimag parcels go to _замын унаа_). **No free delivery threshold.** Read from `shop.store_config` (`delivery_fee`, `chat_delivery_fee`), never hardcoded.
- **Cutoff time:** `11:00` Ulaanbaatar time, read from `shop.store_config`.
- **Storefront bundles:** 2 bottles **`8% off`**, 3-month supply **`12% off`**.
- **A line keeps the price it was ordered at.** Changing a product's price later never touches old orders.
- **Line prices are editable on manual orders.**
- **Suggested selling price:** `priceFromAmazon` in `packages/contracts/src/product.ts`, rounded to `5,000₮` steps, editable inline in `±5,000₮` steps with live margin `%`.
- **Checkout always reads live prices and stock from Postgres**, never from cache.

## Cost

- **Landed cost per unit, in `₮`:**
  ```text
  (item USD + shipment shipping USD shared by weight) × the supplier order's FX
  ```
  `weight_grams` is strictly positive or `NULL` (SQL `CHECK > 0`). Never substitute `0` or a guessed weight.
- **Freight is one bill per batch**, shared by weight over every line of the batch, however many Amazon orders it has. One product without a weight leaves the whole batch's cost unknown; once the last weight is in, the lines already received get their cost.
- **Landed cost is frozen when the shipment is received in `/arrivals`.** A known cost never changes.
- **Every sold line snapshots the product's current cost at the moment stock moves.**
- **Unknown cost is `null`, never `0`.**

## Customers

- **Customers have a UUIDv7 ID.** Phone is text, normalized to 8 digits, unique when present, nullable for walk-ins and Messenger-only buyers.
- **PostHog person ID** is `customer.id` UUID, never a phone hash.
- **Messenger identities** live in `(customer, page, PSID)`. One person can write to more than one page.
- **Changing the phone on an order means picking or creating a different customer.** Nothing has a foreign key on a phone number.

## Every order records

- `source`: `messenger_bot`, `messenger_human`, `web`, `brand_site`, `phone`, `walk_in`, `notebook`
- `fulfillment_type`: `courier`, `pickup`, `in_store`
- `payment_terms`: `prepay` or `cod`

## Hard lines

- **Cancel orders, never delete them.**
- **Bot and models go through `@amerik/core` services** (same contract as Admin v5). The bot creates `new` orders; it never records a payment and never moves stock directly.
- **Benefit wording is allowed:** say what an ingredient is for, such as sleep, heart or immunity, when the label or a recognised source supports it. Never say a product cures or treats a disease or replaces medicine.
- **"Official" (албан ёсны) wording is allowed on the store.** Owner decision, December 2026. Permit and registration numbers appear only once they exist.
