import { eslintCompatPlugin } from "vite-plus/lint/plugins";

import { noClientOnlyPaymentRule } from "./rules/no-client-only-payment.ts";
import { noCommentsRule } from "./rules/no-comments.ts";
import { noDirectOutboxInsertRule } from "./rules/no-direct-outbox-insert.ts";
import { noHardcodedStoreConfigRule } from "./rules/no-hardcoded-store-config.ts";
import { noIfStatementRule } from "./rules/no-if-statement.ts";
import { noLocalStorageOpsStateRule } from "./rules/no-localstorage-ops-state.ts";
import { noRpcPermissionBypassRule } from "./rules/no-rpc-permission-bypass.ts";
import { noSilentIgnoreRule } from "./rules/no-silent-ignore.ts";
import { noSqlTemplateRule } from "./rules/no-sql-template.ts";
import { noStringIdRule } from "./rules/no-string-id.ts";
import { noUnscopedEffectPromiseRule } from "./rules/no-unscoped-effect-promise.ts";
import { noWallClockOrSleepInTestsRule } from "./rules/no-wall-clock-or-sleep-in-tests.ts";
import { oneClockRule } from "./rules/one-clock.ts";
import { preferCatchTagsRule } from "./rules/prefer-catch-tags.ts";
import { preferEffectFnRule } from "./rules/prefer-effect-fn.ts";

const amerikPlugin = eslintCompatPlugin({
  meta: { name: "amerik" },
  rules: {
    "no-client-only-payment": noClientOnlyPaymentRule,
    "no-comments": noCommentsRule,
    "no-direct-outbox-insert": noDirectOutboxInsertRule,
    "no-hardcoded-store-config": noHardcodedStoreConfigRule,
    "no-if-statement": noIfStatementRule,
    "no-localstorage-ops-state": noLocalStorageOpsStateRule,
    "no-rpc-permission-bypass": noRpcPermissionBypassRule,
    "no-silent-ignore": noSilentIgnoreRule,
    "no-sql-template": noSqlTemplateRule,
    "no-string-id": noStringIdRule,
    "no-unscoped-effect-promise": noUnscopedEffectPromiseRule,
    "no-wall-clock-or-sleep-in-tests": noWallClockOrSleepInTestsRule,
    "one-clock": oneClockRule,
    "prefer-catch-tags": preferCatchTagsRule,
    "prefer-effect-fn": preferEffectFnRule,
  },
});

export default amerikPlugin;
