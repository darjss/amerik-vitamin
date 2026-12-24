import {
  NothingOwed,
  OrderId,
  OrderNotFound,
  QPayInvoiceId,
  QPayInvoiceResult,
  QPayPaymentStatus,
  QPayUnavailable,
  WrongOrderStatus,
} from "@amerik/contracts";
import { Database, dieOnDatabaseError, schema } from "@amerik/db";
import { and, desc, eq, gt, isNotNull } from "drizzle-orm";
import * as Config from "effect/Config";
import { QPayPort } from "@amerik/core";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";

import { owed, recordPayment } from "../domain/orders";

const { orders, qpayInvoices } = schema;

export const qpayConfig = Config.all({
  url: Config.String("QPAY_URL"),
  username: Config.String("QPAY_USERNAME"),
  password: Config.Redacted("QPAY_PASSWORD"),
});

const Token = Schema.Struct({ access_token: Schema.String });

const INVOICE_CODE = "AMERIK_VITAMIN_INVOICE";

const make = Effect.fn("QPay.make")(function* make(
  config: Effect.Success<typeof qpayConfig>,
  callbackUrl: string,
) {
  const base = config.url.endsWith("/") ? config.url : `${config.url}/`;

  const http = (yield* HttpClient.HttpClient).pipe(
    HttpClient.retryTransient({ schedule: Schedule.exponential("500 millis"), times: 2 }),
    HttpClient.filterStatusOk,
  );

  const post = <A, I>(
    operation: string,
    path: string,
    output: Schema.Codec<A, I>,
    request: (request: HttpClientRequest.HttpClientRequest) => HttpClientRequest.HttpClientRequest,
  ) =>
    http.execute(request(HttpClientRequest.post(`${base}${path}`))).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(output)),

      Effect.catchReason("HttpClientError", "StatusCodeError", ({ response }, error) =>
        response.text.pipe(
          Effect.flatMap((body) =>
            Effect.logError("qpay refused", { operation, body: body.slice(0, 300) }),
          ),
          Effect.ignore({ log: true }),
          Effect.andThen(Effect.fail(error)),
        ),
      ),
      Effect.timeout("15 seconds"),
      Effect.tapError((cause) => Effect.logError("qpay request failed", { operation, cause })),
      Effect.mapError(() => new QPayUnavailable()),
      Effect.withSpan(`QPay.${operation}`),
    );

  const token = yield* Effect.cached(
    post(
      "token",
      "auth/token",
      Token,
      HttpClientRequest.basicAuth(config.username, config.password),
    ).pipe(Effect.map((body) => body.access_token)),
  );

  const authed = <A, I>(
    operation: string,
    path: string,
    output: Schema.Codec<A, I>,
    body: Schema.Json,
  ) =>
    Effect.flatMap(token, (accessToken) =>
      post(operation, path, output, (request) =>
        request.pipe(
          HttpClientRequest.bearerToken(accessToken),
          HttpClientRequest.bodyJsonUnsafe(body),
        ),
      ),
    );

  return QPayPort.of({
    createInvoice: (input) =>
      authed("createInvoice", "invoice", QPayInvoiceResult, {
        invoice_code: INVOICE_CODE,
        sender_invoice_no: input.senderInvoiceNo,
        invoice_receiver_code: "terminal",
        sender_branch_code: "SALBAR1",
        invoice_description: input.description,
        amount: input.amount,
        callback_url: `${callbackUrl}?order=${input.orderId}`,
      }),

    checkInvoice: (invoiceId: QPayInvoiceId) =>
      authed("checkInvoice", "payment/check", QPayPaymentStatus, {
        object_type: "INVOICE",
        object_id: invoiceId,
        offset: { page_number: 1, page_limit: 100 },
      }),
  });
});

export const qpayLayer = (config: Effect.Success<typeof qpayConfig>, callbackUrl: string) =>
  Layer.effect(QPayPort, make(config, callbackUrl)).pipe(Layer.provide(FetchHttpClient.layer));

const INVOICE_REUSE_HOURS = 24;

export const createQPayInvoice = Effect.fn("createQPayInvoice")(function* createQPayInvoice(
  orderId: OrderId,
) {
  const db = yield* Database;
  const qpay = yield* QPayPort;

  const [found] = yield* db.select().from(orders).where(eq(orders.id, orderId));

  const order = yield* Effect.fromOption(
    Option.fromNullishOr(found),
    () => new OrderNotFound({ orderId }),
  ).pipe(
    Effect.filterOrFail(
      (row) => row.status !== "cancelled",
      (row) => new WrongOrderStatus({ orderId, status: row.status }),
    ),
  );

  const amount = yield* owed(order).pipe(
    Effect.filterOrFail(
      (value) => value > 0,
      () => new NothingOwed({ orderId }),
    ),
  );

  const nowDt = yield* DateTime.now;
  const reuseSince = DateTime.toDateUtc(DateTime.subtract(nowDt, { hours: INVOICE_REUSE_HOURS }));

  const [existing] = yield* db
    .select()
    .from(qpayInvoices)
    .where(
      and(
        eq(qpayInvoices.orderId, orderId),
        eq(qpayInvoices.amount, amount),
        gt(qpayInvoices.createdAt, reuseSince),
        isNotNull(qpayInvoices.qrText),
        isNotNull(qpayInvoices.qrImage),
        isNotNull(qpayInvoices.urls),
      ),
    )
    .orderBy(desc(qpayInvoices.createdAt))
    .limit(1);

  return yield* existing !== undefined &&
  existing.qrText !== null &&
  existing.qrImage !== null &&
  existing.urls !== null &&
  existing.urls.length > 0
    ? Effect.succeed({
        invoiceId: existing.id,
        amount: existing.amount,
        qrText: existing.qrText,
        qrImage: existing.qrImage,
        shortUrl: existing.shortUrl ?? "",
        urls: existing.urls,
      })
    : Effect.gen(function* issueInvoice() {
        const createdAt = DateTime.toDateUtc(nowDt);

        const invoice = yield* qpay.createInvoice({
          orderId: order.id,
          senderInvoiceNo: `${order.number}-${createdAt.getTime()}`,
          amount,
          description: `Amerik Vitamin #${order.number}`,
        });

        yield* db.insert(qpayInvoices).values({
          id: invoice.invoice_id,
          orderId,
          amount,
          qrText: invoice.qr_text,
          qrImage: invoice.qr_image,
          shortUrl: invoice.qPay_shortUrl,
          urls: invoice.urls,
          createdAt,
        });

        return {
          invoiceId: invoice.invoice_id,
          amount,
          qrText: invoice.qr_text,
          qrImage: invoice.qr_image,
          shortUrl: invoice.qPay_shortUrl,
          urls: invoice.urls,
        };
      });
}, dieOnDatabaseError);

export const checkQPayInvoices = Effect.fn("checkQPayInvoices")(function* checkQPayInvoices(
  orderId: OrderId,
) {
  const db = yield* Database;
  const qpay = yield* QPayPort;

  const invoices = yield* db
    .select({ id: qpayInvoices.id })
    .from(qpayInvoices)
    .where(eq(qpayInvoices.orderId, orderId));

  const checks = yield* Effect.forEach(invoices, (invoice) => qpay.checkInvoice(invoice.id));
  const paid = checks.flatMap((check) => check.rows).filter((row) => row.payment_status === "PAID");

  yield* Effect.forEach(
    paid,
    (row) =>
      recordPayment(
        { orderId, amount: row.payment_amount, method: "qpay", providerRef: row.payment_id },
        "qpay",
      ).pipe(
        Effect.catchTag("PaymentConflict", (error) =>
          Effect.logError("qpay payment conflicts with a recorded one", {
            providerRef: error.providerRef,
            orderId,
          }),
        ),

        Effect.catchTags({ OrderNotFound: Effect.die, RefundExceedsPaid: Effect.die }),
      ),
    { discard: true },
  );

  return { invoices: invoices.length, paid: paid.length };
}, dieOnDatabaseError);

const SWEEP_WINDOW_HOURS = 96;

const FRESH_INVOICE_MINUTES = 120;

const SWEEP_EVERY_MINUTES = 5;

const OLDER_INVOICE_EVERY_MINUTES = 60;

export const sweepQPayInvoices = Effect.fn("sweepQPayInvoices")(function* sweepQPayInvoices() {
  const db = yield* Database;
  const current = yield* DateTime.now;
  const since = DateTime.toDateUtc(DateTime.subtract(current, { hours: SWEEP_WINDOW_HOURS }));

  const recent = yield* db
    .select({ id: orders.id, total: orders.total, invoicedAt: qpayInvoices.createdAt })
    .from(qpayInvoices)
    .innerJoin(orders, eq(orders.id, qpayInvoices.orderId))
    .where(gt(qpayInvoices.createdAt, since))
    .orderBy(desc(qpayInvoices.createdAt));

  const due = recent.filter(({ invoicedAt }) => {
    const ageMinutes = Math.floor(
      (DateTime.toEpochMillis(current) - invoicedAt.getTime()) / 60_000,
    );

    return (
      ageMinutes < FRESH_INVOICE_MINUTES ||
      ageMinutes % OLDER_INVOICE_EVERY_MINUTES < SWEEP_EVERY_MINUTES
    );
  });

  yield* Effect.forEach(
    new Map(due.map((order) => [order.id, order])).values(),
    (order) =>
      checkQPayInvoices(order.id).pipe(
        Effect.when(Effect.map(owed(order), (balance) => balance > 0)),
        Effect.catchTag("QPayUnavailable", () =>
          Effect.logWarning("qpay sweep could not check order", { orderId: order.id }),
        ),
      ),
    { concurrency: 4, discard: true },
  );
}, dieOnDatabaseError);

export const qpayCallback = HttpServerRequest.schemaSearchParams(
  Schema.Struct({ order: OrderId }),
).pipe(
  Effect.flatMap(({ order }) => checkQPayInvoices(order)),
  Effect.map((checked) => HttpServerResponse.jsonUnsafe({ ok: true, ...checked })),
  Effect.catchTags({
    SchemaError: () =>
      Effect.succeed(HttpServerResponse.jsonUnsafe({ ok: false }, { status: 400 })),
    QPayUnavailable: () =>
      Effect.succeed(HttpServerResponse.jsonUnsafe({ ok: false }, { status: 503 })),
  }),
  Effect.withSpan("qpayCallback"),
);
