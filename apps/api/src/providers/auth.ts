import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import {
  Authenticated,
  CurrentUser,
  Forbidden,
  Unauthorized,
  type CurrentPrincipal,
  type Role,
} from "@amerik/contracts";
import { authTables, promiseDatabase } from "@amerik/db";
import { betterAuth } from "better-auth";
import * as Config from "effect/Config";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpBody, HttpServerRequest, HttpServerResponse } from "effect/http";

import { webOrigin } from "../../infra/stage";
import { constantTimeEqual } from "../http/crypto";

const emailSetConfig = (name: string) =>
  Config.Array(Schema.Trim, name).pipe(
    Config.option,
    Config.map(
      Option.match({
        onNone: () => new Set<string>(),
        onSome: (emails) => new Set(emails.map((email) => email.toLowerCase()).filter(Boolean)),
      }),
    ),
  );

const authConfig = Config.all({
  secret: Config.Redacted("BETTER_AUTH_SECRET"),
  googleClientId: Config.String("GOOGLE_CLIENT_ID"),
  googleClientSecret: Config.Redacted("GOOGLE_CLIENT_SECRET"),
  messengerBotToken: Config.Redacted("MESSENGER_BOT_API_TOKEN").pipe(Config.option),
  opsCliToken: Config.Redacted("OPS_CLI_API_TOKEN").pipe(Config.option),
  serviceToken: Config.Redacted("API_SERVICE_TOKEN").pipe(Config.option),
  owners: emailSetConfig("OWNER_EMAILS"),
  packers: emailSetConfig("PACKER_EMAILS"),
  dashboardEmails: emailSetConfig("DASHBOARD_EMAILS"),
});

const OWNER_ONLY_RPCS: ReadonlySet<string> = new Set([
  "setPrice",
  "archiveProduct",
  "nameProduct",
  "saveCutout",
  "createProduct",
  "updateProduct",
  "uploadProductImage",
  "saveBrand",
  "saveCategory",
  "assignKhanCredit",
  "cancelOrder",
  "cancelChatOrder",
  "receiveBatch",
  "closeBatch",
]);

export const MESSENGER_BOT_SCOPES: ReadonlySet<string> = new Set([
  "listProducts",
  "getProduct",
  "catalogOptions",
  "storeConfig",
  "subscribeRestockWaitlist",
  "listStoreCatalog",
  "getStoreProduct",
  "searchStoreProducts",
  "placeStoreOrder",
  "recordChatMessage",
  "getChat",
  "reserveChatSend",
  "settleChatSend",
  "listUnansweredMessages",
  "listChatMessages",
  "saveChatBasket",
  "placeChatOrder",
  "listChatOrders",
  "createChatPaymentLink",
  "changeChatOrderAddress",
  "cancelChatOrder",
  "tellMom",
]);

export const OPS_CLI_SCOPES: ReadonlySet<string> = new Set([
  "me",
  "health",
  "home",
  "orderCounts",
  "listOrders",
  "getOrder",
  "findCustomer",
  "listPackingQueue",
  "listProducts",
  "getProduct",
  "catalogOptions",
  "listBatches",
  "getBatch",
  "receiveBatch",
  "closeBatch",
  "listUnmatchedKhanCredits",
  "countStock",
  "receiveStock",
  "setPrice",
  "createProduct",
  "updateProduct",
  "archiveProduct",
  "nameProduct",
  "saveCutout",
  "storeConfig",
  "listStoreCatalog",
  "getStoreProduct",
  "searchStoreProducts",
]);

const SERVICE_ACTORS = new Set(["messenger-bot", "telegram-admin", "ops-cli"]);

const resolveServiceActor = (header: string | undefined, fallback: string) =>
  header !== undefined && SERVICE_ACTORS.has(header) ? header : fallback;

export interface ServiceTokenConfig {
  readonly messengerBotToken: Option.Option<Redacted.Redacted<string>>;
  readonly opsCliToken: Option.Option<Redacted.Redacted<string>>;
  readonly serviceToken: Option.Option<Redacted.Redacted<string>>;
}

const matchesToken = (
  expected: Option.Option<Redacted.Redacted<string>>,
  provided: string | undefined,
) =>
  Option.match(expected, {
    onNone: () => Effect.succeed(false),
    onSome: (secret) =>
      provided === undefined
        ? Effect.succeed(false)
        : constantTimeEqual(Redacted.value(secret), provided),
  });

export const authenticateServiceToken = Effect.fn("Auth.serviceToken")(
  function* authenticateServiceToken(
    tokens: ServiceTokenConfig,
    headers: Readonly<Record<string, string | undefined>>,
  ): Effect.fn.Return<CurrentPrincipal | null> {
    const providedToken = headers["x-service-token"] ?? headers["x-admin-bot-token"];
    const actorHeader = headers["x-actor"];

    const messengerMatched = yield* matchesToken(tokens.messengerBotToken, providedToken);
    const opsMatched = yield* matchesToken(tokens.opsCliToken, providedToken);
    const legacyMatched = yield* matchesToken(tokens.serviceToken, providedToken);

    return messengerMatched
      ? {
          email: "messenger-bot@amerikvitamin.mn",
          role: "packer",
          scopes: MESSENGER_BOT_SCOPES,
        }
      : opsMatched
        ? {
            email: `${resolveServiceActor(actorHeader, "ops-cli")}@amerikvitamin.mn`,
            role: "owner",
            scopes: OPS_CLI_SCOPES,
          }
        : legacyMatched
          ? {
              email: `${resolveServiceActor(actorHeader, "service")}@amerikvitamin.mn`,
              role: "packer",
              scopes: MESSENGER_BOT_SCOPES,
            }
          : null;
  },
);

const AmountPayload = Schema.Struct({ amount: Schema.Number });

export const authorizePrincipal = (
  principal: CurrentPrincipal,
  rpcTag: string,
  isRefund = false,
): Effect.Effect<CurrentPrincipal, Forbidden> =>
  principal.scopes !== undefined && !principal.scopes.has(rpcTag)
    ? Effect.fail(new Forbidden({ reason: "scope_denied" }))
    : principal.role === "packer" &&
        (isRefund || (principal.scopes === undefined && OWNER_ONLY_RPCS.has(rpcTag)))
      ? Effect.fail(new Forbidden({ reason: "owner_required" }))
      : Effect.succeed(principal);

export const authSettings = Effect.gen(function* authSettings() {
  return { ...(yield* authConfig), baseURL: yield* webOrigin };
});

type AuthSettings = Effect.Success<typeof authSettings>;

export type RoleSets = Pick<AuthSettings, "owners" | "packers" | "dashboardEmails">;

export const resolveUserRole = (
  settings: RoleSets,
  user: { readonly email: string; readonly emailVerified: boolean },
): Role | null => {
  const email = user.email.toLowerCase();
  const hasExplicitOwners = settings.owners.size > 0;

  return !user.emailVerified
    ? null
    : hasExplicitOwners
      ? settings.owners.has(email)
        ? "owner"
        : settings.packers.has(email)
          ? "packer"
          : null
      : settings.packers.has(email)
        ? "packer"
        : settings.dashboardEmails.has(email)
          ? "owner"
          : null;
};

const DAY = 60 * 60 * 24;

const isAllowedAdmin = (settings: RoleSets, user: { email: string; emailVerified: boolean }) =>
  resolveUserRole(settings, user) !== null;

class AuthFault extends Data.TaggedError("AuthFault")<{ readonly error: string }> {}

const nativeCall = <A>(call: () => Promise<A>) =>
  Effect.tryPromise({
    try: call,
    catch: (error) => new AuthFault({ error: error instanceof Error ? error.name : "unknown" }),
  }).pipe(Effect.orDie);

const logAt = {
  debug: Effect.logDebug,
  info: Effect.logInfo,
  warn: Effect.logWarning,
  error: Effect.logError,
};

const buildAuth = (
  settings: AuthSettings,
  database: Effect.Success<typeof promiseDatabase>,
  runSync: <A, E>(effect: Effect.Effect<A, E>) => A,
) =>
  betterAuth({
    appName: "Amerik Vitamin",
    baseURL: settings.baseURL,
    basePath: "/api/auth",
    secret: Redacted.value(settings.secret),
    trustedOrigins: [settings.baseURL],
    database: drizzleAdapter(database, { provider: "pg", schema: authTables, usePlural: true }),
    socialProviders: {
      google: {
        clientId: settings.googleClientId,
        clientSecret: Redacted.value(settings.googleClientSecret),
        prompt: "select_account",
      },
    },
    session: { expiresIn: 90 * DAY, updateAge: DAY },
    account: { encryptOAuthTokens: true },
    advanced: { database: { generateId: () => crypto.randomUUID() } },
    telemetry: { enabled: false },
    onAPIError: { throw: true },
    logger: {
      log: (level, message, ...args) =>
        runSync(
          logAt[level](`better-auth: ${message}`, {
            errors: args.filter((arg) => arg instanceof Error).map((error) => error.name),
          }),
        ),
    },
    databaseHooks: {
      user: { create: { before: async (user) => isAllowedAdmin(settings, user) } },
    },
  });

const makeAuth = Effect.fn("Auth.make")(function* makeAuth(settings: AuthSettings) {
  const database = yield* promiseDatabase;
  const runSync = Effect.runSyncWith(yield* Effect.context<never>());

  return buildAuth(settings, database, runSync);
});

export const authRoute = Effect.fn("Auth.route")(function* authRoute(settings: AuthSettings) {
  const request = yield* HttpServerRequest.toWeb(yield* HttpServerRequest.HttpServerRequest).pipe(
    Effect.orDie,
  );

  const auth = yield* makeAuth(settings);
  const response = yield* nativeCall(() => auth.handler(request));
  const body = new Uint8Array(yield* nativeCall(() => response.arrayBuffer()));

  return HttpServerResponse.fromWeb(response).pipe(
    HttpServerResponse.setBody(
      HttpBody.uint8Array(body, response.headers.get("content-type") ?? undefined),
    ),
    HttpServerResponse.setHeader("cache-control", "no-store"),
  );
});

export const AuthenticatedLive = (settings: AuthSettings) =>
  Layer.effect(
    Authenticated,
    Effect.gen(function* authenticated() {
      const database = yield* promiseDatabase;
      const runSync = Effect.runSyncWith(yield* Effect.context<never>());

      return Authenticated.of(
        Effect.fn("Authenticated")(function* authenticate(effect, { headers, rpc, payload }) {
          const isRefund =
            Predicate.isTagged("recordPayment")(rpc) &&
            Option.exists(
              Schema.decodeUnknownOption(AmountPayload)(payload),
              ({ amount }) => amount < 0,
            );

          const servicePrincipal = yield* authenticateServiceToken(settings, headers);

          const sessionPrincipal =
            servicePrincipal !== null
              ? servicePrincipal
              : yield* nativeCall(() =>
                  buildAuth(settings, database, runSync).api.getSession({
                    headers: new Headers(headers),
                    query: { disableRefresh: true, disableCookieCache: true },
                  }),
                ).pipe(
                  Effect.flatMap((found) => {
                    const role = found === null ? null : resolveUserRole(settings, found.user);

                    return found === null || role === null
                      ? Effect.fail(new Unauthorized())
                      : Effect.succeed({
                          email: found.user.email.toLowerCase(),
                          role,
                        } satisfies CurrentPrincipal);
                  }),
                );

          const principal = yield* authorizePrincipal(sessionPrincipal, rpc._tag, isRefund);

          return yield* Effect.provideService(effect, CurrentUser, principal);
        }),
      );
    }),
  );
