import * as Context from "effect/Context";
import * as Schema from "effect/Schema";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";

export class CurrentUser extends Context.Service<CurrentUser, { readonly email: string }>()(
  "amerik/CurrentUser",
) {}

export class Unauthorized extends Schema.TaggedError<
  Unauthorized,
  { readonly brand: unique symbol }
>()("Unauthorized", {}) {}

export class Authenticated extends RpcMiddleware.Service<
  Authenticated,
  { provides: CurrentUser }
>()("amerik/Authenticated", { error: Unauthorized }) {}
