import { ApiClient, createWrite } from "@amerik/sdk";
import type { AppServices, KnownError } from "@amerik/sdk";
import type * as Effect from "effect/Effect";

export const createApiWrite = (options?: Parameters<typeof createWrite>[0]) => {
  const { write, ...state } = createWrite(options);

  const send = <A, E extends KnownError>(
    call: (api: ApiClient["Service"]) => Effect.Effect<A, E, AppServices>,
    done: (value: A) => void = () => {},
  ) => void write(ApiClient.use(call), done);

  return { ...state, send };
};
