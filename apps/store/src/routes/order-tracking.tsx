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
            <Header />

            <main class="mx-auto w-full max-w-xl flex-1 px-4 pb-12 pt-5">
              <header class="mb-8 text-center">
                <a href="/" class="text-[15px] font-medium text-ink-muted">
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 mid">Захиалга хянах</h1>
                <p class="mt-2 text-[15px] text-ink-muted">
                  Messenger эсвэл SMS-ээр ирсэн холбоос эсвэл захиалгын кодоо оруулна уу
                </p>
              </header>

              <form onSubmit={handleSubmit} class="patch field p-5">
                <label for="order-tracking-input">Захиалга хянах холбоос эсвэл код</label>
                <input
                  id="order-tracking-input"
                  type="text"
                  value={input()}
                  onInput={(event) => {
                    setInput(event.currentTarget.value);
                    setErrorMsg(undefined);
                  }}
                  placeholder="https://amerikvitamin.mn/order/..."
                />

                <Show when={errorMsg()}>{(message) => <p role="alert">{message()}</p>}</Show>

                <button type="submit" class="cloth mt-4 w-full">
                  Төлөв шалгах
                </button>
              </form>

              <section class="mt-5 patch p-5 text-[15px] leading-relaxed text-ink-muted">
                <h2 class="text-[17px] font-bold">Холбоосоо хаанаас олох вэ?</h2>
                <p class="mt-2">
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
