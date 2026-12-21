import * as Effect from "effect/Effect";

import { deployStage } from "./stage";

export const apiHostname = "api-v2.amerikvitamin.mn";

export const apiDevPort = 8788;

export const apiDomain = deployStage.pipe(
  Effect.map((stage) => (stage === "production" ? apiHostname : undefined)),
);

export const apiOrigin = deployStage.pipe(
  Effect.map((stage) =>
    stage === "production" ? `https://${apiHostname}` : `http://localhost:${apiDevPort}`,
  ),
);
