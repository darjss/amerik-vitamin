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
            <Header />

            <main class="mx-auto w-full max-w-2xl flex-1 px-4 pb-12 pt-5">
              <header class="mb-8">
                <a href="/" class="text-[15px] font-medium text-ink-muted">
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 mid">Бидэнтэй холбогдох</h1>
                <p class="mt-2 text-[15px] text-ink-muted">
                  Асуулт, захиалгын талаар Facebook хуудсаар бидэнд мессеж бичээрэй
                </p>
              </header>

              <div class="space-y-5">
                <section class="lines overflow-hidden patch">
                  <a
                    href={FACEBOOK_PAGE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="flex items-center justify-between gap-4 p-5"
                  >
                    <div>
                      <div class="text-[19px] font-extrabold tracking-tight">
                        Facebook / Messenger
                      </div>
                      <div class="mt-0.5 text-[17px] font-bold">Amerik Vitamin</div>
                      <p class="mt-0.5 text-[15px] text-ink-muted">
                        Захиалга, хүргэлт, бүтээгдэхүүний асуултад хамгийн хурдан хариулна
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a
                    href={INSTAGRAM_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    class="flex items-center justify-between gap-4 p-5"
                  >
                    <div>
                      <div class="text-[19px] font-extrabold tracking-tight">Instagram</div>
                      <div class="mt-0.5 text-[17px] font-bold">@amerikhunsbaraa</div>
                      <p class="mt-0.5 text-[15px] text-ink-muted">
                        Шинэ ирсэн бүтээгдэхүүний мэдээлэл
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a
                    href={`mailto:${SUPPORT_EMAIL}`}
                    class="flex items-center justify-between gap-4 p-5"
                  >
                    <div>
                      <div class="text-[19px] font-extrabold tracking-tight">И-мэйл</div>
                      <div class="mt-0.5 text-[17px] font-bold">{SUPPORT_EMAIL}</div>
                      <p class="mt-0.5 text-[15px] text-ink-muted">Бичгээр хүсэлт илгээх</p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>

                  <a href="/shipping" class="flex items-center justify-between gap-4 p-5">
                    <div>
                      <div class="text-[19px] font-extrabold tracking-tight">Хүргэлт</div>
                      <div class="mt-0.5 text-[17px] font-bold">Улаанбаатар + Орон нутаг</div>
                      <p class="mt-0.5 text-[15px] text-ink-muted">
                        Өдөр бүр {cutoffText()} цагаас хойш
                      </p>
                    </div>
                    <span class="shrink-0 text-[18px] text-ink-muted">→</span>
                  </a>
                </section>

                <section class="patch p-5">
                  <h2 class="text-[17px] font-bold">Чухал мэдэгдэл</h2>
                  <p class="mt-2 text-[15px] leading-relaxed text-ink">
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
