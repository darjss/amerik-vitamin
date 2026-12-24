import { money } from "@amerik/sdk/format";
import { createSignal, For, onSettled, Show } from "solid-js";

import { copyTextWithFallback } from "../lib/clipboard";
import { Button } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

export function PayTransferSection(props: {
  account: string;
  accountName: string | null;
  amount: number;
  reference: string;
  lead: boolean;
}) {
  const [copied, setCopied] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  onSettled(() => () => clearTimeout(timer));

  const accountDigits = () => props.account.replaceAll(/\s+/gu, "");

  const rows = () => [
    {
      field: "account",
      testId: "khan-account",
      label: "Хаан банкны данс",
      shown: props.account,
      value: accountDigits(),
    },
    {
      field: "amount",
      testId: "khan-amount",
      label: "Дүн",
      shown: money(props.amount),
      value: String(props.amount),
    },
    {
      field: "ref",
      testId: "khan-ref",
      label: "Гүйлгээний утга",
      shown: props.reference,
      value: props.reference,
    },
  ];

  const copy = async (field: string, value: string) => {
    const method = await copyTextWithFallback(value);
    clearTimeout(timer);
    setFailed(method === "manual");
    setCopied(method === "manual" ? undefined : field);
    timer = setTimeout(() => setCopied(undefined), 2200);
  };

  const copyAll = () =>
    copy(
      "all",
      [
        `Хаан банк: ${accountDigits()}`,
        ...(props.accountName ? [`Нэр: ${props.accountName}`] : []),
        `Дүн: ${props.amount}`,
        `Утга: ${props.reference}`,
      ].join("\n"),
    );

  return (
    <Patch>
      <div class="flex items-center gap-3">
        <img src="/banks/khaan.webp" alt="" width={36} height={36} class="rounded-cloth" />
        <Heading size="section">Энэ данс руу шилжүүлнэ үү</Heading>
      </div>
      <For each={rows()} keyed={(row) => row.field}>
        {(row) => (
          <div class="flex items-center justify-between gap-3 border-b-2 border-dashed border-line py-3">
            <div class="min-w-0">
              <small class="block text-sm text-ink-muted">{row().label}</small>
              <b
                data-testid={row().testId}
                class="text-xl leading-tight font-black tracking-tight wrap-anywhere tabular-nums"
              >
                {row().shown}
              </b>
              <Show when={row().field === "account" && props.accountName}>
                {(name) => <small class="mt-0.5 block text-sm text-ink-muted">{name()}</small>}
              </Show>
            </div>
            <Button
              tone={copied() === row().field ? "sky" : "butter"}
              data-copy={row().field}
              data-done={copied() === row().field ? "" : undefined}
              onClick={() => void copy(row().field, row().value)}
            >
              {copied() === row().field ? "Хууллаа" : "Хуулах"}
            </Button>
          </div>
        )}
      </For>
      <Button
        tone={props.lead ? "cloth" : "butter"}
        class="mt-5 w-full"
        data-copy="all"
        onClick={() => void copyAll()}
      >
        {copied() === "all" ? "Бүгдийг хууллаа" : "Бүгдийг хуулах"}
      </Button>
      <p role="status" class="mt-3 text-base">
        {failed()
          ? "Хуулж чадсангүй. Дугаар дээр удаан дарж хуулна уу."
          : "Гүйлгээний утгыг заавал бичээрэй. Мөнгө орсны дараа энэ хуудас өөрөө шинэчлэгдэнэ."}
      </p>
    </Patch>
  );
}
