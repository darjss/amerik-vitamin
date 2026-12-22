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
      {
        code: "export const PayPage = () => { createEffect(() => { setInterval(checkPayment, 2000); }); return <div />; };",
        filename: "/repo/apps/store/src/routes/pay/[code].tsx",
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
      {
        code: "export const PayPage = () => { createEffect(() => props.code, (code) => { const _s = code ? void loadQPay(code) : undefined; }); return <div />; };",
        filename: "/repo/apps/store/src/routes/pay/[code].tsx",
        errors: [{ messageId: "effectPaymentFetch" }],
      },
      {
        code: "export const PayPage = () => { createEffect(() => { void createQPayForLinkAction(props.code); }); return <div />; };",
        filename: "/repo/apps/store/src/routes/pay/[code].tsx",
        errors: [{ messageId: "effectPaymentFetch" }],
      },
    ],
  },
);
