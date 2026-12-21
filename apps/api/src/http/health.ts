import { DatabaseUnavailable } from "@amerik/contracts";
import { ping } from "@amerik/db";
import * as Effect from "effect/Effect";

export const pingDatabase = ping.pipe(
  Effect.catchCause(() => Effect.fail(new DatabaseUnavailable())),
);
