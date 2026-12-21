import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noHardcodedStoreConfigRule } from "./no-hardcoded-store-config.ts";

new RuleTester().run("no-hardcoded-store-config", noHardcodedStoreConfigRule, {
  valid: [
    { code: "const fee = config.deliveryFee;", filename: "/repo/apps/api/src/orders.ts" },
    { code: "const account = config.khanAccount;", filename: "/repo/apps/api/src/pay.ts" },
    { code: "const deliveryFee = 7000;", filename: "/repo/packages/db/src/seed.ts" },
    { code: "const deliveryFee = 7000;", filename: "/repo/apps/api/src/orders.test.ts" },
    { code: "const timeoutMs = 5000;", filename: "/repo/apps/api/src/qpay.ts" },
  ],
  invalid: [
    {
      code: "const deliveryFee = 7000;",
      filename: "/repo/apps/api/src/orders.ts",
      errors: [{ messageId: "hardcodedConfig" }],
    },
    {
      code: 'const feeLabel = "7,000₮";',
      filename: "/repo/apps/web/src/checkout.tsx",
      errors: [{ messageId: "hardcodedConfig" }],
    },
    {
      code: 'const khanAccount = "5003123456";',
      filename: "/repo/apps/api/src/payments.ts",
      errors: [{ messageId: "hardcodedConfig" }],
    },
    {
      code: 'const accountLast4 = "7435";',
      filename: "/repo/apps/web/src/pay.tsx",
      errors: [{ messageId: "hardcodedConfig" }],
    },
    {
      code: 'const cutoffTime = "13:00";',
      filename: "/repo/apps/api/src/orders.ts",
      errors: [{ messageId: "hardcodedConfig" }],
    },
  ],
});
