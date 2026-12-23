import { money } from "@amerik/sdk/format";
import { createSignal, For, onSettled, Show } from "solid-js";

import { copyTextWithFallback } from "../lib/clipboard";

export function PayTransferSection(props: {
  account: string;
  accountName: string | null;
  amount: number;
  reference: string;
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
    <section class="patch p-5">
      <h2 class="flex items-center gap-3 text-[19px] font-extrabold tracking-tight">
        <img src="/banks/khaan.webp" alt="" width={36} height={36} class="rounded-lg" />
        Энэ данс руу шилжүүлнэ үү
      </h2>
      <For each={rows()} keyed={(row) => row.field}>
        {(row) => (
          <div class="copyrow">
            <div class="min-w-0">
              <small>{row().label}</small>
              <b data-testid={row().testId}>{row().shown}</b>
              <Show when={row().field === "account" && props.accountName}>
                {(name) => <small class="mt-0.5">{name()}</small>}
              </Show>
            </div>
            <button
              type="button"
              data-copy={row().field}
              data-done={copied() === row().field ? "" : undefined}
              onClick={() => void copy(row().field, row().value)}
            >
              {copied() === row().field ? "Хууллаа" : "Хуулах"}
            </button>
          </div>
        )}
      </For>
      <button
        type="button"
        class="cloth mt-5 w-full"
        data-copy="all"
        onClick={() => void copyAll()}
      >
        {copied() === "all" ? "Бүгдийг хууллаа" : "Бүгдийг хуулах"}
      </button>
      <p role="status" class="mt-3 text-[15px]">
        {failed()
          ? "Хуулж чадсангүй. Дугаар дээр удаан дарж хуулна уу."
          : "Гүйлгээний утгыг заавал бичээрэй. Мөнгө орсны дараа энэ хуудас өөрөө шинэчлэгдэнэ."}
      </p>
    </section>
  );
}
