import { createMemo, For, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL } from "../lib/seo";

const REASONS = [
  "Бүтээгдэхүүнүүд маань АНУ-аас импортлосон бүтээгдэхүүнүүд юм.",
  "Хүнсний нэмэлт бүтээгдэхүүн нь нээсний дараа буцааж борлуулах боломжгүй байдаг.",
  "Импортын барааны онцлогоос шалтгаалан буцаалт хүлээн авах боломжгүй.",
] as const;

export default function ReturnsRefundsPage() {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Буцаалт ба Буцаан олголт | Amerik Vitamin"
              description="Amerik Vitamin-ийн бараа буцаалт, буцаан олголтын бодлого. Бид бараа буцаалт хүлээн авдаггүй."
              canonical="/returns-refunds"
              noindex
            />
            <Header />

            <main class="mx-auto w-full max-w-2xl flex-1 px-4 pb-12 pt-5">
              <header class="mb-8">
                <a href="/" class="text-[15px] font-medium text-ink-muted">
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 mid">Буцаалт ба Буцаан олголт</h1>
                <p class="mt-2 text-[15px] text-ink-muted">Бид бараа буцаалт хүлээн авдаггүй</p>
              </header>

              <div class="space-y-5">
                <section class="patch p-5">
                  <h2 class="text-[19px] font-extrabold tracking-tight">
                    Яагаад буцаалт хүлээн авдаггүй вэ?
                  </h2>
                  <ul class="mt-3 space-y-2 text-[15px] leading-relaxed text-ink-muted">
                    <For each={REASONS} keyed={false}>
                      {(reason) => (
                        <li class="flex items-start gap-2">
                          <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                          <span>{reason()}</span>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>

                <section class="patch p-5">
                  <h2 class="text-[17px] font-bold">Бүтээгдэхүүнээ сайтар сонгоно уу</h2>
                  <p class="mt-2 text-[15px] leading-relaxed text-ink">
                    Захиалга өгөхөөс өмнө бүтээгдэхүүний тайлбар, найрлага, хэмжээг сайтар уншиж,
                    өөртөө тохирох эсэхийг нягтлан шалгана уу. Асуулт байвал{" "}
                    <a href="/contact" class="font-semibold text-ink underline underline-offset-4">
                      холбоо барих
                    </a>{" "}
                    хуудсаар бидэнд хандана уу.
                  </p>
                </section>

                <section class="patch p-5">
                  <h2 class="text-[19px] font-extrabold tracking-tight">Буцаан олголт</h2>
                  <p class="mt-2 text-[15px] leading-relaxed text-ink-muted">
                    Бид <strong class="text-ink">буцаан олголт хийдэггүй</strong>. Төлбөр төлсний
                    дараа захиалгыг цуцлах боломжгүй. Хэрэв бүтээгдэхүүний чанартай холбоотой
                    асуудал гарвал{" "}
                    <a
                      href={FACEBOOK_PAGE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="font-semibold text-ink underline underline-offset-4"
                    >
                      Facebook хуудсаар
                    </a>{" "}
                    бидэнтэй холбогдож шийдвэрлүүлэх боломжтой.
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
