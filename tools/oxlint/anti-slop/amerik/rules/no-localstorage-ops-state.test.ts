import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noLocalStorageOpsStateRule } from "./no-localstorage-ops-state.ts";

new RuleTester().run("no-localstorage-ops-state", noLocalStorageOpsStateRule, {
  valid: [
    'localStorage.setItem("theme", "cream");',
    'localStorage.getItem("color-scheme");',
    'sessionStorage.getItem("locale");',
  ],
  invalid: [
    {
      code: 'localStorage.setItem("packing-ticks", JSON.stringify(ticks));',
      errors: [{ messageId: "opsStateInStorage" }],
    },
    {
      code: 'localStorage.getItem("picked_items");',
      errors: [{ messageId: "opsStateInStorage" }],
    },
    {
      code: 'sessionStorage.setItem("order-queue", "[]");',
      errors: [{ messageId: "opsStateInStorage" }],
    },
    {
      code: 'window.localStorage.setItem("dispatch-batch", "1");',
      errors: [{ messageId: "opsStateInStorage" }],
    },
  ],
});
