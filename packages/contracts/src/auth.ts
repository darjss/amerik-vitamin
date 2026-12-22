import * as Context from "effect/Context";
import * as Schema from "effect/Schema";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";

export const Role = Schema.Literals(["owner", "packer"]);

export type Role = typeof Role.Type;

export const SessionUser = Schema.Struct({
  email: Schema.String,
  role: Role,
});

export type SessionUser = typeof SessionUser.Type;

export interface CurrentPrincipal {
  readonly email: string;
  readonly role: Role;
  readonly scopes?: ReadonlySet<string>;
}

export class CurrentUser extends Context.Service<CurrentUser, CurrentPrincipal>()(
  "amerik/CurrentUser",
) {}

export class Unauthorized extends Schema.TaggedError<
  Unauthorized,
  { readonly brand: unique symbol }
>()("Unauthorized", {}) {}

export class Forbidden extends Schema.TaggedError<Forbidden, { readonly brand: unique symbol }>()(
  "Forbidden",
  {
    reason: Schema.optional(Schema.String),
  },
) {}

export class Authenticated extends RpcMiddleware.Service<
  Authenticated,
  { provides: CurrentUser }
>()("amerik/Authenticated", { error: Schema.Union([Unauthorized, Forbidden]) }) {}
