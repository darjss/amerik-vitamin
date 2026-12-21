import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noRpcPermissionBypassRule } from "./no-rpc-permission-bypass.ts";

new RuleTester().run("no-rpc-permission-bypass", noRpcPermissionBypassRule, {
  valid: [
    "Api.toLayer({ storeConfig: () => loadStoreConfig(), subscribeRestockWaitlist: input => subscribeRestockWaitlist(input) });",
    "Api.toLayer({ listStoreCatalog: () => listStoreCatalog(), getStoreProduct: input => getStoreProduct(input.slug), searchStoreProducts: input => searchStoreProducts(input.query), placeStoreOrder: input => placeStoreOrder(input), resolvePaymentLink: input => resolvePaymentLink(input.code), createQPayForLink: input => createQPayForLink(input.code) });",
    "export const Handlers = Api.toLayer({ health: () => Effect.succeed({ ok: true }) });",
    "export const Handlers = Api.toLayer({ placeOrder: (input) => withActor((actor) => placeOrder(input, actor)) });",
    "export const Handlers = Api.toLayer({ archiveProduct: (input) => requireOwner(() => archiveProduct(input)) });",
    "export const Handlers = Api.toLayer({ listOrders: (input) => withRole('packer', () => listOrders(input)) });",
  ],
  invalid: [
    {
      code: "Api.toLayer({ assignKhanCredit: input => assignKhanCredit(input) });",
      errors: [{ messageId: "missingGuard", data: { name: "assignKhanCredit" } }],
    },
    {
      code: "export const Handlers = Api.toLayer({ listOrders: (input) => listOrders(input) });",
      errors: [{ messageId: "missingGuard", data: { name: "listOrders" } }],
    },
    {
      code: "export const Handlers = Api.toLayer({ archiveProduct: (input) => archiveProduct(input) });",
      errors: [{ messageId: "missingGuard", data: { name: "archiveProduct" } }],
    },
  ],
});
