import { eslintCompatPlugin } from "vite-plus/lint/plugins";

import { noClientOnlyPaymentRule } from "./rules/no-client-only-payment.ts";
import { noHardcodedStoreConfigRule } from "./rules/no-hardcoded-store-config.ts";
import { noLocalStorageOpsStateRule } from "./rules/no-localstorage-ops-state.ts";
import { noRpcPermissionBypassRule } from "./rules/no-rpc-permission-bypass.ts";
import { noSilentIgnoreRule } from "./rules/no-silent-ignore.ts";
import { noSqlTemplateRule } from "./rules/no-sql-template.ts";
import { noStringIdRule } from "./rules/no-string-id.ts";
import { noWallClockOrSleepInTestsRule } from "./rules/no-wall-clock-or-sleep-in-tests.ts";
import { oneClockRule } from "./rules/one-clock.ts";
import { preferCatchTagsRule } from "./rules/prefer-catch-tags.ts";
import { preferEffectFnRule } from "./rules/prefer-effect-fn.ts";

/** Rules for this repo's own conventions. Each rule has one RuleTester test beside it. */
const amerikPlugin = eslintCompatPlugin({
  meta: { name: "amerik" },
  rules: {
    "no-client-only-payment": noClientOnlyPaymentRule,
    "no-hardcoded-store-config": noHardcodedStoreConfigRule,
    "no-localstorage-ops-state": noLocalStorageOpsStateRule,
    "no-rpc-permission-bypass": noRpcPermissionBypassRule,
    "no-silent-ignore": noSilentIgnoreRule,
    "no-sql-template": noSqlTemplateRule,
    "no-string-id": noStringIdRule,
    "no-wall-clock-or-sleep-in-tests": noWallClockOrSleepInTestsRule,
    "one-clock": oneClockRule,
    "prefer-catch-tags": preferCatchTagsRule,
    "prefer-effect-fn": preferEffectFnRule,
  },
});

export default amerikPlugin;
