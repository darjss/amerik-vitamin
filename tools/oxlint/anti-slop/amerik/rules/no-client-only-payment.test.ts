import { RuleTester } from "vite-plus/lint/plugins-dev";

import { noClientOnlyPaymentRule } from "./no-client-only-payment.ts";

new RuleTester({ languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } }).run(
  "no-client-only-payment",
  noClientOnlyPaymentRule,
  {
    valid: [
      {
        code: "export const PayPage = () => <div>{props.amount} {props.account}</div>;",
        filename: "/repo/apps/web/src/routes/pay/[order].tsx",
      },
      {
        code: "export const PayPage = () => <Show when={props.ready}><div>{props.amount}</div></Show>;",
        filename: "/repo/apps/web/src/routes/pay/[order].tsx",
      },
      {
        code: "export const Home = () => <Show when={isBrowser}><div>hi</div></Show>;",
        filename: "/repo/apps/web/src/routes/index.tsx",
      },
    ],
    invalid: [
      {
        code: "export const PayPage = () => <Show when={isBrowser}><div>{props.amount}</div></Show>;",
        filename: "/repo/apps/web/src/routes/pay/[order].tsx",
        errors: [{ messageId: "clientOnlyPayment" }],
      },
      {
        code: "export const PayPage = () => <Show when={!isServer}><div>{props.amount}</div></Show>;",
        filename: "/repo/apps/web/src/components/payment-card.tsx",
        errors: [{ messageId: "clientOnlyPayment" }],
      },
      {
        code: "export const PayPage = () => { onMount(() => load()); return <div />; };",
        filename: "/repo/apps/web/src/routes/pay/[order].tsx",
        errors: [{ messageId: "clientOnlyPayment" }],
      },
      {
        code: "export const PayPage = () => <PayCard client:only />;",
        filename: "/repo/apps/web/src/routes/pay/[order].tsx",
        errors: [{ messageId: "clientOnlyPayment" }],
      },
    ],
  },
);
