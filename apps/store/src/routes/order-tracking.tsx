import { useNavigate } from "@solidjs/router";
import { createMemo, createSignal, Loading, Show } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL } from "../lib/seo";

const extractOrderToken = (raw: string): string | undefined => {
  const trimmed = raw.trim();
  const pathMatch = /\/(?:order|pay)\/([^/?#\s]+)/u.exec(trimmed);
  const candidate = pathMatch?.[1] ?? trimmed;
  const cleaned = candidate.replace(/^\/+|\/+$/u, "");

  return cleaned.length >= 4 && !cleaned.includes(" ") && !cleaned.includes("/")
    ? cleaned
    : undefined;
};

export default function OrderTrackingPage() {
  const navigate = useNavigate();
  const info = createMemo(() => fetchPublicStoreInfo());
  const [input, setInput] = createSignal("");
  const [errorMsg, setErrorMsg] = createSignal<string>();

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const token = extractOrderToken(input());

    const _handled = token
      ? navigate(`/order/${encodeURIComponent(token)}`)
      : setErrorMsg("Messenger эсвэл SMS-ээр ирсэн захиалгын холбоос эсвэл кодоо оруулна уу.");
  };

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Захиалга хянах | Amerik Vitamin"
              description="Amerik Vitamin - захиалгынхаа төлөвийг хянах. Messenger эсвэл SMS-ээр ирсэн холбоосоо оруулан шалгана уу."
              canonical="/order-tracking"
            />
            <Header config={current().storeConfig} />

            <main class="mx-auto w-full max-w-xl flex-1 px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
              <header class="mb-8 text-center">
                <a
                  href="/"
                  class="text-[13px] font-medium text-ink-muted no-underline hover:text-ink"
                >
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 text-[26px] font-bold tracking-tight text-ink sm:text-[30px]">
                  Захиалга хянах
                </h1>
                <p class="mt-1.5 text-[14px] text-ink-muted">
                  Messenger эсвэл SMS-ээр ирсэн холбоос эсвэл захиалгын кодоо оруулна уу
                </p>
              </header>

              <form
                onSubmit={handleSubmit}
                class="rounded-2xl border border-line bg-surface p-5 sm:p-6"
              >
                <label for="order-tracking-input" class="block text-[13px] font-semibold text-ink">
                  Захиалга хянах холбоос эсвэл код
                </label>
                <input
                  id="order-tracking-input"
                  type="text"
                  value={input()}
                  onInput={(event) => {
                    setInput(event.currentTarget.value);
                    setErrorMsg(undefined);
                  }}
                  placeholder="https://amerikvitamin.mn/order/..."
                  class="mt-2 h-11 w-full rounded-xl border border-line bg-canvas px-3.5 text-[15px] text-ink placeholder:text-ink-muted/70 focus:border-ink/40 focus:outline-none"
                />

                <Show when={errorMsg()}>
                  {(message) => (
                    <p class="mt-2 text-[12.5px] font-medium text-danger">{message()}</p>
                  )}
                </Show>

                <button
                  type="submit"
                  class="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-ink px-4 text-[14px] font-semibold text-surface transition hover:bg-ink/90 active:scale-[0.99]"
                >
                  Төлөв шалгах
                </button>
              </form>

              <section class="mt-5 rounded-2xl border border-line bg-surface p-5 text-[13.5px] leading-relaxed text-ink-muted sm:p-6">
                <h2 class="text-[14.5px] font-bold text-ink">Холбоосоо хаанаас олох вэ?</h2>
                <p class="mt-1.5">
                  Захиалга баталгаажсаны дараа бид таны Facebook Messenger эсвэл утсанд SMS-ээр
                  захиалга хянах хувийн холбоос илгээдэг. Хэрэв холбоосоо алдсан бол{" "}
                  <a
                    href={FACEBOOK_PAGE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="font-semibold text-ink underline underline-offset-4"
                  >
                    Facebook хуудсаар
                  </a>{" "}
                  бидэнд мессеж бичээрэй.
                </p>
              </section>
            </main>

            <Footer config={current().storeConfig} />
            <LazyCartDrawer config={current().storeConfig} />
          </div>
        );
      })()}
    </Loading>
  );
}
