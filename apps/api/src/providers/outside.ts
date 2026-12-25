import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { HttpClient, HttpClientError } from "effect/http";

export const callOutside =
  <E>(timeout: Duration.Input, unavailable: (reason: string, status?: number) => E) =>
  <A, R>(effect: Effect.Effect<A, HttpClientError.HttpClientError | Schema.SchemaError, R>) =>
    effect.pipe(
      Effect.timeout(timeout),
      Effect.catchTags({
        HttpClientError: ({ reason }) =>
          Effect.fail(
            unavailable(
              reason._tag,
              Predicate.isTagged(reason, "StatusCodeError") ? reason.response.status : undefined,
            ),
          ),
        SchemaError: (error) => Effect.fail(unavailable(error.message)),
        TimeoutError: () => Effect.fail(unavailable("timeout")),
      }),
      Effect.provideService(HttpClient.TracerDisabledWhen, () => true),
    );
