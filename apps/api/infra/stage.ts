import { Stage } from "alchemy/Stage";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Match from "effect/Match";
import * as Option from "effect/Option";

export const deployStage = Effect.serviceOption(Stage).pipe(
  Effect.flatMap(
    Option.match({
      onNone: () => Config.String("ALCHEMY_STAGE"),
      onSome: Effect.succeed,
    }),
  ),
  Effect.orDie,
  Effect.flatMap((stage) =>
    Match.value(stage).pipe(
      Match.when("production", () => Effect.succeed("production" as const)),
      Match.when(
        (name) => name.startsWith("dev_"),
        () => Effect.succeed("dev" as const),
      ),
      Match.orElse((name) =>
        Effect.die(new Error(`Unknown stage "${name}"; expected production or dev_<user>`)),
      ),
    ),
  ),
);

export const productionHost = "v2.amerikvitamin.mn";

export const storeBetaHost = "beta.amerikvitamin.mn";

export const devWebPort = 3001;

export const devStorePort = 3002;

export const webOrigin = Effect.map(deployStage, (stage) =>
  stage === "production" ? `https://${productionHost}` : `http://localhost:${devWebPort}`,
);
