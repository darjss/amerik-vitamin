import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import { Authenticated, CurrentUser, Unauthorized } from "@amerik/contracts";
import { authTables, promiseDatabase } from "@amerik/db";
import { betterAuth } from "better-auth";
import * as Config from "effect/Config";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { HttpBody, HttpServerRequest, HttpServerResponse } from "effect/http";

import { webOrigin } from "../../infra/stage";
import { constantTimeEqual } from "../http/crypto";

const authConfig = Config.all({
  secret: Config.Redacted("BETTER_AUTH_SECRET"),
  googleClientId: Config.String("GOOGLE_CLIENT_ID"),
  googleClientSecret: Config.Redacted("GOOGLE_CLIENT_SECRET"),
  serviceToken: Config.Redacted("API_SERVICE_TOKEN").pipe(Config.option),
  admins: Config.Array(Schema.Trim, "DASHBOARD_EMAILS").pipe(
    Config.map((emails) => new Set(emails.map((email) => email.toLowerCase()))),
  ),
});

const SERVICE_ACTORS = new Set(["messenger-bot", "telegram-admin", "ops-cli"]);

const resolveServiceActor = (header: string | undefined) =>
  header !== undefined && SERVICE_ACTORS.has(header) ? header : "service";

export const authenticateServiceToken = Effect.fn("Auth.serviceToken")(
  function* authenticateServiceToken(
    serviceToken: Option.Option<Redacted.Redacted<string>>,
    headers: Readonly<Record<string, string | undefined>>,
  ) {
    const providedToken = headers["x-service-token"] ?? headers["x-admin-bot-token"];

    const matched = yield* Option.match(serviceToken, {
      onNone: () => Effect.succeed(false),
      onSome: (expected) =>
        providedToken === undefined
          ? Effect.succeed(false)
          : constantTimeEqual(Redacted.value(expected), providedToken),
    });

    return matched ? `${resolveServiceActor(headers["x-actor"])}@amerikvitamin.mn` : null;
  },
);

export const authSettings = Effect.gen(function* authSettings() {
  return { ...(yield* authConfig), baseURL: yield* webOrigin };
});

type AuthSettings = Effect.Success<typeof authSettings>;

const DAY = 60 * 60 * 24;

const isAdmin = (settings: AuthSettings, user: { email: string; emailVerified: boolean }) =>
  user.emailVerified && settings.admins.has(user.email.toLowerCase());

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

const makeAuth = Effect.fn("Auth.make")(function* makeAuth(settings: AuthSettings) {
  const database = yield* promiseDatabase;
  const runSync = Effect.runSyncWith(yield* Effect.context<never>());

  return betterAuth({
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
      user: { create: { before: async (user) => isAdmin(settings, user) } },
    },
  });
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
      const auth = yield* makeAuth(settings);

      return Authenticated.of(
        Effect.fn("Authenticated")(function* authenticate(effect, { headers }) {
          const sessionAuth = nativeCall(() =>
            auth.api.getSession({
              headers: new Headers(headers),
              query: { disableRefresh: true, disableCookieCache: true },
            }),
          ).pipe(
            Effect.flatMap((found) =>
              found === null || !isAdmin(settings, found.user)
                ? Effect.fail(new Unauthorized())
                : Effect.provideService(effect, CurrentUser, {
                    email: found.user.email.toLowerCase(),
                  }),
            ),
          );

          const serviceEmail = yield* authenticateServiceToken(settings.serviceToken, headers);

          return yield* serviceEmail !== null
            ? Effect.provideService(effect, CurrentUser, { email: serviceEmail })
            : sessionAuth;
        }),
      );
    }),
  );
