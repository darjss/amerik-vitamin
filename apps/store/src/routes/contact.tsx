import { createMemo, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";

export default function ContactPage() {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();
        const cutoffText = () => formatCutoffTime(current().storeConfig);

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Бидэнтэй холбогдох | Amerik Vitamin"
              description="Amerik Vitamin - бидэнтэй холбогдох мэдээлэл. Facebook хуудас, Instagram, и-мэйл."
              canonical="/contact"
            />
            <Header config={current().storeConfig} />

            <main class="mx-auto w-full max-w-2xl flex-1 px-4 pb-12 pt-8 sm:px-6 sm:pt-12">
              <header class="mb-8">
                <a
                  href="/"
                  class="text-[13px] font-medium text-ink-muted no-underline hover:text-ink"
                >
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 text-[26px] font-bold tracking-tight text-ink sm:text-[30px]">
                  Бидэнтэй холбогдох
                </h1>
                <p class="mt-1.5 text-[14px] text-ink-muted">
                  Асуулт, захиалгын талаар Facebook хуудсаар бидэнд мессеж бичээрэй
                </p>
              </header>

              <div class="space-y-5">
                <section class="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                  <a
                    href={FACEBOOK_PAGE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="flex items-center justify-between gap-4 p-5 no-underline transition hover:bg-canvas/70"
                  >
                    <div>
                      <div class="text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">
                        Facebook / Messenger
                      </div>
                      <div class="mt-0.5 text-[15px] font-bold text-ink">Amerik Vitamin</div>
                      <p class="mt-0.5 text-[13px] text-ink-muted">
                        Захиалга, хүргэлт, бүтээгдэхүүний асуултад хамгийн хурдан хариулна
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a
                    href={INSTAGRAM_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="flex items-center justify-between gap-4 p-5 no-underline transition hover:bg-canvas/70"
                  >
                    <div>
                      <div class="text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">
                        Instagram
                      </div>
                      <div class="mt-0.5 text-[15px] font-bold text-ink">@amerikhunsbaraa</div>
                      <p class="mt-0.5 text-[13px] text-ink-muted">
                        Шинэ ирсэн бүтээгдэхүүний мэдээлэл
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    class="flex items-center justify-between gap-4 p-5 no-underline transition hover:bg-canvas/70"
                  >
                    <div>
                      <div class="text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">
                        И-мэйл
                      </div>
                      <div class="mt-0.5 text-[15px] font-bold text-ink">{SUPPORT_EMAIL}</div>
                      <p class="mt-0.5 text-[13px] text-ink-muted">Бичгээр хүсэлт илгээх</p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a
                    href="/shipping"
                    class="flex items-center justify-between gap-4 p-5 no-underline transition hover:bg-canvas/70"
                  >
                    <div>
                      <div class="text-[11.5px] font-semibold uppercase tracking-wide text-ink-muted">
                        Хүргэлт
                      </div>
                      <div class="mt-0.5 text-[15px] font-bold text-ink">
                        Улаанбаатар + Орон нутаг
                      </div>
                      <p class="mt-0.5 text-[13px] text-ink-muted">
                        Өдөр бүр {cutoffText()} цагаас хойш
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>
                </section>

                <section class="rounded-2xl border border-warn/30 bg-warn-soft/70 p-5 sm:p-6">
                  <h2 class="text-[14.5px] font-bold text-ink">Чухал мэдэгдэл</h2>
                  <p class="mt-1.5 text-[13.5px] leading-relaxed text-ink">
                    Бид <strong>зөвхөн Монгол улсын дотоодод</strong> хүргэлт хийдэг. Олон улсын
                    хүргэлт хийдэггүй. Бараа буцаах, мөнгө буцаан олгох боломжгүй тул бүтээгдэхүүнээ
                    сайтар сонгоно уу.
                  </p>
                </section>
              </div>
            </main>

            <Footer config={current().storeConfig} />
            <LazyCartDrawer config={current().storeConfig} />
          </div>
        );
      })()}
    </Loading>
  );
}
