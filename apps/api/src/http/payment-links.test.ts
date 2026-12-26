import {
  OrderAlreadySettled,
  OrderKey,
  PaymentLinkExpired,
  PaymentLinkNotFound,
  Phone,
  PriceChanged,
  type ProductId,
  QPayInvoiceId,
  TrackingNotFound,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, schema } from "@amerik/db";
import { RuntimeContext } from "alchemy";
import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import {
  authenticateServiceToken,
  authorizePrincipal,
  MESSENGER_BOT_SCOPES,
  OPS_CLI_SCOPES,
  resolveUserRole,
} from "../providers/auth.ts";
import { cancelOrder, placeOrder, recordPayment } from "../domain/orders.ts";
import { remindAbandonedCheckouts } from "../domain/unpaid-orders.ts";
import { dispatchOutbox } from "../providers/outbox.ts";
import { TelegramPort, WeSendPort } from "@amerik/core";
import { Drafts, uploadProductImage } from "../providers/drafts.ts";
import { inspectImageBytes, storeImageBytes } from "../providers/images.ts";
import { IMAGE_CACHE_CONTROL } from "./edge-cache.ts";
import {
  createPaymentLink,
  findOrder,
  resolveOrderTracking,
  resolvePaymentLink,
  smsLinkTo,
} from "./payment-links.ts";
import { openTestShop, utcDate } from "../test-shop.ts";
import { receiveStock, stockMovedRecently } from "../domain/stock.ts";
import { subscribeRestockWaitlist } from "../domain/store.ts";
import {
  createQPayForLink,
  getStoreProduct,
  placeStoreOrder,
  searchStoreProducts,
} from "../domain/storefront.ts";

const secret = Redacted.make("test-only-key");

const {
  orderLines,
  orders,
  outbox,
  products,
  qpayInvoices,
  restockWaitlists,
  slugHistory,
  storeConfig,
} = schema;

const FIXED_ISO = "2026-12-21T06:00:00.000Z";

const AFTER_EXPIRY_ISO = "2026-12-30T06:00:00.000Z";

describe("payment-links", () => {
  const { run, failureOf, query, createProduct, clearOrders } = openTestShop(FIXED_ISO);
  let productId: ProductId;
  let magProductId: ProductId;
  let config: typeof storeConfig.$inferSelect;

  beforeAll(async () => {
    [config] = await query((db) => db.select().from(storeConfig));
    productId = await createProduct("paylink-d3-120", { price: 45_000, stock: 10 });
    magProductId = await createProduct("paylink-magnesium-90", {
      name: "Magnesium Glycinate 90",
      nameMn: "Магни глицинат 90",
      price: 50_000,
      stock: 0,
    });
    await query((db) =>
      db.insert(slugHistory).values({ slug: "old-magnesium-slug", productId: magProductId }),
    );
  });

  beforeEach(async () => {
    await clearOrders();
    await query((db) => db.update(products).set({ stock: 0 }).where(eq(products.id, magProductId)));
  });

  const orderFrom = (source: "web" | "messenger_bot") =>
    placeOrder(
      {
        source,
        terms: "prepay",
        fulfillment: "courier",
        deliveryFee: config.deliveryFee,
        phone: Phone.make("99112233"),
        lines: [{ productId, quantity: 1 }],
      },
      "store",
    );

  const placeWith = (source: "web" | "messenger_bot", isoTime?: string) =>
    run(orderFrom(source), isoTime);

  it("creates a link, reuses existing non-expired link, and resolves order + storeConfig", async () => {
    const placed = await placeWith("web");

    await query((db) =>
      db.insert(qpayInvoices).values({
        id: QPayInvoiceId.make("inv_test_1"),
        orderId: placed.orderId,
        amount: placed.total,
        createdAt: utcDate(FIXED_ISO),
      }),
    );

    const first = await run(createPaymentLink(placed.orderId, secret));
    const second = await run(createPaymentLink(placed.orderId, secret));
    expect(second.code).toBe(first.code);

    const resolved = await run(resolvePaymentLink(first.code, secret));
    expect(resolved.order.id).toBe(placed.orderId);
    expect(resolved.order.total).toBe(placed.total);
    expect(resolved.order.balance).toBe(placed.total);
    expect(resolved.order.lines).toHaveLength(1);
    expect(resolved.invoices).toHaveLength(1);
    expect(resolved.storeConfig.khanAccount).toBe(config.khanAccount);
  });

  it("tells unknown, unpaid-expired and paid-expired links apart", async () => {
    expect(await failureOf(resolvePaymentLink("does-not-exist", secret))).toEqual(
      new PaymentLinkNotFound({ code: "does-not-exist" }),
    );
    expect(await failureOf(resolveOrderTracking("does-not-exist", secret))).toEqual(
      new TrackingNotFound(),
    );

    const placed = await placeWith("web");

    const { code: expiredCode } = await run(createPaymentLink(placed.orderId, secret));
    expect(
      await failureOf(
        resolvePaymentLink(expiredCode, Redacted.make("wrong-key")),
        AFTER_EXPIRY_ISO,
      ),
    ).toEqual(new PaymentLinkNotFound({ code: expiredCode }));
    expect(await failureOf(resolvePaymentLink(expiredCode, secret), AFTER_EXPIRY_ISO)).toEqual(
      new PaymentLinkExpired({ paid: 0 }),
    );
    expect(await failureOf(resolveOrderTracking(expiredCode, secret), AFTER_EXPIRY_ISO)).toEqual(
      new TrackingNotFound(),
    );

    await run(
      recordPayment({ orderId: placed.orderId, amount: placed.total, method: "transfer" }, "test"),
    );
    expect(await failureOf(resolvePaymentLink(expiredCode, secret), AFTER_EXPIRY_ISO)).toEqual(
      new PaymentLinkExpired({ paid: placed.total }),
    );
    expect(await failureOf(createQPayForLink(expiredCode, secret))).toEqual(
      new OrderAlreadySettled({ orderId: placed.orderId }),
    );

    const cancelled = await placeWith("web");
    const { code: cancelledCode } = await run(createPaymentLink(cancelled.orderId, secret));
    await run(cancelOrder(cancelled.orderId, "mom"));
    expect(await failureOf(createQPayForLink(cancelledCode, secret))).toEqual(
      new WrongOrderStatus({ orderId: cancelled.orderId, status: "cancelled" }),
    );
  });

  it("opens an order by its number and phone, and answers every mismatch the same way", async () => {
    const order = await placeWith("web");
    const other = Phone.make("88112233");

    await query((db) =>
      db.update(orders).set({ legacyNumber: "AB12CD34" }).where(eq(orders.id, order.orderId)),
    );

    const open = async (number: string) => {
      const { trackingToken } = await run(
        findOrder({ number, phone: Phone.make("99112233") }, secret),
      );

      return (await run(resolveOrderTracking(trackingToken, secret))).order.id;
    };

    expect(await open(String(order.number))).toBe(order.orderId);
    expect(await open("AB12CD34")).toBe(order.orderId);
    expect(await open("ab12cd34")).toBe(order.orderId);

    const wrongPhone = findOrder({ number: String(order.number), phone: other }, secret);
    const wrongNumber = findOrder({ number: "999999", phone: Phone.make("99112233") }, secret);
    expect(await failureOf(wrongPhone)).toEqual(new TrackingNotFound());
    expect(await failureOf(wrongNumber)).toEqual(new TrackingNotFound());
  });

  it("places one order per order key and never at a total the buyer did not see", async () => {
    const input = {
      phone: Phone.make("99112235"),
      fulfillment: "pickup" as const,
      lines: [{ productId, quantity: 1 }] as const,
      orderKey: OrderKey.make("3f2b8c52-7a0e-4d0f-9f5e-0c2c5a1d7e11"),
      expectedTotal: 45000,
    };

    const setProduct = (values: { price?: number; stock?: number }) =>
      query((db) => db.update(products).set(values).where(eq(products.id, productId)));

    const [first, racing] = await Promise.all([
      run(placeStoreOrder(input, secret)),
      run(placeStoreOrder(input, secret)),
    ]);

    expect(racing.orderId).toBe(first.orderId);

    await setProduct({ price: 46000, stock: 0 });
    const repeated = await run(placeStoreOrder(input, secret));
    await setProduct({ stock: 10 });
    const changed = await failureOf(placeStoreOrder({ ...input, name: "Бат" }, secret));
    await setProduct({ price: 45000 });

    expect(repeated.orderId).toBe(first.orderId);
    expect(repeated.paymentCode).toBe(first.paymentCode);
    expect(repeated.total).toBe(45000);
    expect(repeated.discountTotal).toBeUndefined();
    expect(changed).toEqual(new PriceChanged({ total: 46000 }));
    expect(await query((db) => db.select().from(orders))).toHaveLength(1);

    const edited = await run(placeStoreOrder({ ...input, name: "Бат" }, secret));
    expect(edited.orderId).not.toBe(first.orderId);

    const withoutKey = { ...input, orderKey: undefined, expectedTotal: undefined };
    await run(placeStoreOrder(withoutKey, secret));
    await run(placeStoreOrder(withoutKey, secret));
    expect(await query((db) => db.select().from(orders))).toHaveLength(4);
    expect(await query((db) => db.select().from(orderLines))).toHaveLength(4);
  });

  it("places storefront orders with bundle discounts, delivery fee, payment link, and zero telegram outbox", async () => {
    const order2 = await run(
      placeStoreOrder(
        {
          phone: Phone.make("99112233"),
          fulfillment: "courier",
          lines: [{ productId, quantity: 2 }],
        },
        secret,
      ),
    );

    const unit2 = Math.round((45000 * (100 - config.bundle2DiscountPct)) / 100);
    expect(order2.deliveryFee).toBe(config.deliveryFee);
    expect(order2.discountTotal).toBe((45000 - unit2) * 2);
    expect(order2.total).toBe(unit2 * 2 + config.deliveryFee);

    const resolved = await run(resolvePaymentLink(order2.paymentCode, secret));
    expect(resolved.order.id).toBe(order2.orderId);
    expect(resolved.order.total).toBe(order2.total);

    const order3 = await run(
      placeStoreOrder(
        {
          phone: Phone.make("99112234"),
          fulfillment: "pickup",
          lines: [{ productId, quantity: 3 }],
        },
        secret,
      ),
    );

    const unit3 = Math.round((45000 * (100 - config.bundle3DiscountPct)) / 100);
    expect(order3.deliveryFee).toBe(0);
    expect(order3.discountTotal).toBe((45000 - unit3) * 3);
    expect(order3.total).toBe(unit3 * 3);

    const outboxRows = await query((db) => db.select().from(outbox));
    expect(outboxRows).toHaveLength(0);
  });

  const STORE_URL = "https://beta.amerikvitamin.mn";

  const sendAll = async (isoTime: string) => {
    const texts: Array<string> = [];

    await run(
      dispatchOutbox(smsLinkTo(STORE_URL, secret)).pipe(
        Effect.provideService(TelegramPort, { send: () => Effect.void }),
        Effect.provideService(WeSendPort, {
          sendSms: (row) => Effect.sync(() => texts.push(row.text)),
        }),
      ),
      isoTime,
    );

    return texts;
  };

  it("reminds an unpaid order once with a working link, only 09:00-21:30 UB, and withdraws on cancel", async () => {
    const placed = await placeWith("web", "2026-12-20T14:00:00.000Z");
    const cancelled = await placeWith("web", "2026-12-20T14:01:00.000Z");
    const remind = remindAbandonedCheckouts(STORE_URL, secret);
    const queued = () => query((db) => db.select().from(outbox));

    const reminders = async () =>
      (await queued()).filter((row) => row.kind === "abandoned_pay_reminder");

    await run(remind, "2026-12-21T00:59:00.000Z");
    expect(await reminders()).toHaveLength(0);

    await run(remind, "2026-12-21T01:00:00.000Z");
    await run(remind, "2026-12-21T01:05:00.000Z");
    expect(await reminders()).toHaveLength(2);

    await run(cancelOrder(cancelled.orderId, "mom"));
    expect(await sendAll("2026-12-21T13:30:00.000Z")).toEqual([]);

    const [text] = await sendAll("2026-12-21T13:29:00.000Z");
    const [message, code] = text.split(`${STORE_URL}/pay/`);
    expect(message).toBe(
      `Amerik Vitamin: #${placed.number}, ${placed.total.toLocaleString("en-US")}₮ tulbur huleej baina. `,
    );
    expect(text.length).toBeLessThanOrEqual(160);
    expect((await run(resolvePaymentLink(code, secret))).order.id).toBe(placed.orderId);
  });

  it("drops claimed reminders whose order is cancelled or partly paid before their turn", async () => {
    const first = await placeWith("web", "2026-12-21T05:00:00.000Z");
    const cancelled = await placeWith("web", "2026-12-21T05:00:01.000Z");
    const partlyPaid = await placeWith("web", "2026-12-21T05:00:02.000Z");
    const texts: Array<string> = [];

    await run(remindAbandonedCheckouts(STORE_URL, secret));

    const db = await run(Database);

    const changeOthers = Effect.all([
      cancelOrder(cancelled.orderId, "mom"),
      recordPayment({ orderId: partlyPaid.orderId, amount: 1000, method: "transfer" }, "mom"),
    ]).pipe(Effect.provideService(Database, db), Effect.orDie);

    await run(
      dispatchOutbox().pipe(
        Effect.provideService(TelegramPort, { send: () => Effect.void }),
        Effect.provideService(WeSendPort, {
          sendSms: (row) =>
            Effect.sync(() => texts.push(row.text)).pipe(Effect.andThen(changeOthers)),
        }),
      ),
    );

    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain(`#${first.number}`);
    expect(await query((db) => db.select().from(outbox))).toHaveLength(1);
  });

  it("reminds the newest order after more than fifty reminded ones", async () => {
    const remind = remindAbandonedCheckouts(STORE_URL, secret);

    await run(Effect.repeat(orderFrom("web"), { times: 50 }));
    await run(Effect.repeat(remind, { times: 5 }), "2026-12-21T07:00:00.000Z");
    expect(await query((db) => db.select().from(outbox))).toHaveLength(51);

    const newest = await placeWith("web", "2026-12-21T07:01:00.000Z");
    await run(remind, "2026-12-21T08:00:00.000Z");

    const keys = (await query((db) => db.select().from(outbox))).map((row) => row.idempotencyKey);

    expect(keys).toContain(`abandoned_pay_reminder:${newest.orderId}`);
  });

  it("confirms a paid website order to the buyer once and stays silent for Messenger", async () => {
    const web = await placeWith("web");
    const late = await placeWith("web");
    const messenger = await placeWith("messenger_bot");

    const pay = (order: typeof web, isoTime: string) =>
      run(
        recordPayment({ orderId: order.orderId, amount: order.total, method: "transfer" }, "test"),
        isoTime,
      );

    await pay(web, "2026-12-21T02:59:00.000Z");
    await pay(messenger, "2026-12-21T02:59:00.000Z");
    await pay(web, "2026-12-21T02:59:30.000Z");
    const [text, ...rest] = await sendAll("2026-12-21T02:59:59.000Z");
    const [message, token] = text.split(`${STORE_URL}/order/`);

    expect(rest).toEqual([]);
    expect(message).toBe(
      `Amerik Vitamin: #${web.number} tulbur orloo. 12/21-nd hurgeltend garna. `,
    );
    expect((await run(resolveOrderTracking(token, secret))).order.id).toBe(web.orderId);

    await pay(late, "2026-12-21T15:00:00.000Z");
    const [lateText] = await sendAll("2026-12-21T15:00:01.000Z");
    expect(lateText).toContain(`#${late.number} tulbur orloo. 12/22-nd hurgeltend garna. `);

    const delayed = await placeWith("web");
    await pay(delayed, "2026-12-21T02:59:00.000Z");
    const [delayedText] = await sendAll("2026-12-21T16:00:00.000Z");
    expect(delayedText).toContain(`#${delayed.number} tulbur orloo. ${STORE_URL}/order/`);
  });

  it("supports storefront product lookup, slug redirects, and Mongolian-English search synonyms", async () => {
    const active = await run(getStoreProduct("paylink-magnesium-90"));
    expect(active._tag).toBe("Product");

    const redirect = await run(getStoreProduct("old-magnesium-slug"));
    expect(redirect._tag).toBe("Redirect");
    expect("targetSlug" in redirect ? redirect.targetSlug : null).toBe("paylink-magnesium-90");

    const matches = await run(searchStoreProducts("магни"));
    expect(matches.map((item) => item.id)).toContain(magProductId);
  });

  it("authenticates scoped service tokens, rejects invalid tokens, and enforces owner/packer RBAC", async () => {
    const tokens = {
      messengerBotToken: Option.some(Redacted.make("bot-secret-123")),
      opsCliToken: Option.some(Redacted.make("ops-secret-456")),
      serviceToken: Option.some(Redacted.make("svc-secret-789")),
    };

    const authenticate = (headers: Parameters<typeof authenticateServiceToken>[1]) =>
      Effect.runPromise(authenticateServiceToken(tokens, headers));

    const botPrincipal = await authenticate({
      "x-service-token": "bot-secret-123",
      "x-actor": "messenger-bot",
    });

    expect(botPrincipal?.email).toBe("messenger-bot@amerikvitamin.mn");
    expect(botPrincipal?.role).toBe("packer");
    expect(botPrincipal?.scopes).toBe(MESSENGER_BOT_SCOPES);

    const allowed = async (...request: Parameters<typeof authorizePrincipal>) =>
      Exit.isSuccess(await Effect.runPromiseExit(authorizePrincipal(...request)));

    expect(await allowed(botPrincipal!, "placeStoreOrder")).toBe(true);
    expect(await allowed(botPrincipal!, "placeChatOrder")).toBe(true);
    expect(await allowed(botPrincipal!, "cancelChatOrder")).toBe(true);

    for (const denied of [
      "archiveProduct",
      "setPrice",
      "cancelOrder",
      "reopenOrder",
      "createPaymentLink",
      "editOrder",
      "getOrder",
      "listOrders",
      "placeOrder",
      "recordPayment",
      "countStock",
      "assignKhanCredit",
    ]) {
      expect(await allowed(botPrincipal!, denied)).toBe(false);
    }

    const opsPrincipal = await authenticate({
      "x-service-token": "ops-secret-456",
      "x-actor": "ops-cli",
    });

    expect(opsPrincipal?.email).toBe("ops-cli@amerikvitamin.mn");
    expect(opsPrincipal?.role).toBe("owner");
    expect(opsPrincipal?.scopes).toBe(OPS_CLI_SCOPES);

    const legacyPrincipal = await authenticate({
      "x-admin-bot-token": "svc-secret-789",
      "x-actor": "unknown-actor",
    });

    expect(legacyPrincipal?.email).toBe("service@amerikvitamin.mn");
    expect(legacyPrincipal?.role).toBe("packer");
    expect(legacyPrincipal?.scopes).toBe(MESSENGER_BOT_SCOPES);

    const rejected = await authenticate({
      "x-service-token": "wrong-token",
      "x-actor": "telegram-admin",
    });

    expect(rejected).toBeNull();

    const fallbackRoles = {
      owners: new Set<string>(),
      packers: new Set(["mom@amerikvitamin.mn"]),
      dashboardEmails: new Set(["owner@amerikvitamin.mn", "mom@amerikvitamin.mn"]),
    };

    expect(
      resolveUserRole(fallbackRoles, { email: "OWNER@amerikvitamin.mn", emailVerified: true }),
    ).toBe("owner");
    expect(
      resolveUserRole(fallbackRoles, { email: "mom@amerikvitamin.mn", emailVerified: true }),
    ).toBe("packer");
    expect(
      resolveUserRole(fallbackRoles, { email: "stranger@amerikvitamin.mn", emailVerified: true }),
    ).toBeNull();
    expect(
      resolveUserRole(fallbackRoles, { email: "owner@amerikvitamin.mn", emailVerified: false }),
    ).toBeNull();

    const packer = { email: "mom@amerikvitamin.mn", role: "packer" as const };
    expect(await allowed(packer, "markShipped")).toBe(true);
    expect(await allowed(packer, "recordPayment", false)).toBe(true);
    expect(await allowed(packer, "recordPayment", true)).toBe(false);
    expect(await allowed(packer, "setPrice")).toBe(false);
    expect(await allowed(packer, "cancelOrder")).toBe(false);
    expect(await allowed(packer, "reopenOrder")).toBe(false);
    expect(await allowed(packer, "cancelChatOrder")).toBe(false);
    expect(await allowed(packer, "uploadProductImage")).toBe(false);
  });

  it("sees stock that moved in the last ten minutes, and forgets it afterwards", async () => {
    await run(receiveStock({ productId, received: 1 }, "test"));

    expect(await run(stockMovedRecently())).toBe(true);
    expect(await run(stockMovedRecently(), AFTER_EXPIRY_ISO)).toBe(false);
  });

  it("wakes restock waitlist once when receiveStock crosses from 0 to positive", async () => {
    await run(subscribeRestockWaitlist({ productId: magProductId, phone: Phone.make("88112233") }));

    await run(receiveStock({ productId: magProductId, received: 5 }, "admin"));
    await run(receiveStock({ productId: magProductId, received: 3 }, "admin"));

    const waitlistRows = await query((db) =>
      db.select().from(restockWaitlists).where(eq(restockWaitlists.productId, magProductId)),
    );

    expect(waitlistRows).toHaveLength(1);
    expect(waitlistRows[0]?.notifiedAt).not.toBeNull();

    const notified = await query((db) =>
      db.select().from(outbox).where(eq(outbox.kind, "restock_waitlist")),
    );

    expect(notified).toHaveLength(1);
    expect(await sendAll(FIXED_ISO)).toEqual([
      `Amerik Vitamin: Magnesium Glycinate 90 dahin orloo! ${STORE_URL}/p/paylink-magnesium-90`,
    ]);
  });

  it("sniffs image magic bytes, content-addresses R2 keys with 1y immutable cacheControl, and rejects non-images", async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44,
      0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f,
      0x15, 0xc4, 0x89,
    ]);

    const inspected = await Effect.runPromise(inspectImageBytes(pngBytes));
    expect(inspected).toEqual({ contentType: "image/png", ext: "png" });

    const svgBytes = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>");
    const rejectedSvg = await Effect.runPromise(Effect.flip(inspectImageBytes(svgBytes)));
    expect(rejectedSvg._tag).toBe("InvalidImage");
    expect(rejectedSvg.reason).toBe("unsupported_type");

    const rejectedEmpty = await Effect.runPromise(Effect.flip(inspectImageBytes(new Uint8Array())));
    expect(rejectedEmpty.reason).toBe("empty");

    const storedCalls: Array<{ key: string; contentType?: string; cacheControl?: string }> = [];

    const mockBucket = {
      put: (
        key: string,
        _body: Uint8Array,
        options?: { httpMetadata?: { contentType?: string; cacheControl?: string } },
      ) =>
        Effect.sync(() => {
          storedCalls.push({
            key,
            contentType: options?.httpMetadata?.contentType,
            cacheControl: options?.httpMetadata?.cacheControl,
          });

          return null;
        }),
    };

    const runtimeLayer = Layer.succeed(RuntimeContext, {} as never);

    const first = await Effect.runPromise(
      storeImageBytes(mockBucket as never, "products", pngBytes).pipe(Effect.provide(runtimeLayer)),
    );

    const second = await Effect.runPromise(
      storeImageBytes(mockBucket as never, "products", pngBytes).pipe(Effect.provide(runtimeLayer)),
    );

    expect(first.key).toMatch(/^products\/[0-9a-f]{64}\.png$/u);
    expect(second.key).toBe(first.key);
    expect(storedCalls[0]).toEqual({
      key: first.key,
      contentType: "image/png",
      cacheControl: IMAGE_CACHE_CONTROL,
    });

    const base64Png = Buffer.from(pngBytes).toString("base64");

    const uploaded = await Effect.runPromise(
      uploadProductImage(`data:image/png;base64,${base64Png}`).pipe(
        Effect.provide(
          Layer.merge(
            Layer.succeed(Drafts, {
              workflow: {} as never,
              bucket: mockBucket as never,
              origin: "https://img.amerikvitamin.mn",
            }),
            runtimeLayer,
          ),
        ),
      ),
    );

    expect(uploaded.url).toBe(`https://img.amerikvitamin.mn/${first.key}`);
  });
});
