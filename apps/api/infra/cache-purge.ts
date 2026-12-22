import * as Alchemy from "alchemy";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { deployStage, storeBetaHost } from "./stage";

export const managedSecret = (envKey: string, randomKey: string) =>
  Config.Redacted(envKey).pipe(
    Config.option,
    Effect.orDie,
    Effect.flatMap(
      Option.match({
        onSome: (secret) => Effect.succeed(Output.asOutput(secret)),
        onNone: () => Alchemy.makeRandom(randomKey),
      }),
    ),
  );

export const storeCachePurgeSecret = managedSecret(
  "STORE_CACHE_PURGE_SECRET",
  "StoreCachePurgeSecret",
);

export const storePublicUrl = Config.String("STORE_PUBLIC_URL").pipe(
  Config.option,
  Effect.orDie,
  Effect.flatMap(
    Option.match({
      onSome: (url) => Effect.succeed(url),
      onNone: () =>
        Effect.map(deployStage, (stage) =>
          stage === "production" ? `https://${storeBetaHost}` : "",
        ),
    }),
  ),
);
