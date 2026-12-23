import { money } from "@amerik/sdk/format";
import { createMemo, For, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";

const buildFaqs = (deliveryFeeText: string, cutoffText: string) =>
  [
    {
      q: "Бүтээгдэхүүнүүд хаанаас ирдэг вэ?",
      a: "Бүтээгдэхүүнүүд маань АНУ-аас импортлосон витамин, эрдэс бодис, хүнсний нэмэлтүүд юм.",
    },
    {
      q: "Хүргэлт хэр удаж байна вэ?",
      a: `Захиалгыг өдөр бүр ${cutoffText} цагаас хойш хүргэнэ. ${cutoffText} цагаас өмнөх захиалгыг өдөрт нь, хойно өгсөн захиалгыг маргааш хүргэнэ. Улаанбаатар хотын бүх дүүрэгт хүргэлт хийнэ.`,
    },
    {
      q: "Хөдөө орон нутаг руу хүргэлт хийдэг үү?",
      a: "Тийм ээ, бид орон нутаг руу Замын Унаа-аар илгээдэг. Тээврийн зардлыг хүлээн авагч хариуцна.",
    },
    {
      q: "Хүргэлтийн хураамж хэд вэ?",
      a: `Улаанбаатар хот болон орон нутгийн хүргэлтэд стандарт ${deliveryFeeText} тооцогдоно. Орон нутгийн Замын Унаа тээврийн зардлыг хүлээн авагч хариуцна.`,
    },
    {
      q: "Бараа буцааж болох уу?",
      a: "Уучлаарай, импортын хүнсний нэмэлт бүтээгдэхүүний онцлогоос шалтгаалан бараа буцаалт хүлээн авдаггүй. Захиалга өгөхөөс өмнө найрлага, хэмжээг сайтар шалгана уу.",
    },
    {
      q: "Мөнгө буцаан олгох боломжтой юу?",
      a: "Төлбөр төлсний дараа захиалгыг цуцлах, буцаан олголт хийх боломжгүй. Бүтээгдэхүүний чанартай холбоотой асуудал гарвал Facebook хуудсаар бидэнтэй холбогдоно уу.",
    },
    {
      q: "Төлбөрийн ямар хэлбэр хүлээн авдаг вэ?",
      a: "Бид банкны дансаар шилжүүлэх болон QPay-ээр төлбөр хүлээн авдаг. QPay ашиглан банкны апп-аар хурдан төлөх боломжтой.",
    },
    {
      q: "Захиалгаа хэрхэн хянах вэ?",
      a: "Messenger эсвэл SMS-ээр ирсэн захиалга хянах холбоосыг нээх, эсвэл Захиалга хянах хуудсанд холбоос/кодоо оруулан төлөвийг шалгах боломжтой.",
    },
  ] as const;

export default function FaqPage() {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();
        const feeText = () => money(current().storeConfig.deliveryFee);
        const cutoffText = () => formatCutoffTime(current().storeConfig);
        const faqs = () => buildFaqs(feeText(), cutoffText());

        const jsonLd = () =>
          JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs().map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: {
                "@type": "Answer",
                text: item.a,
              },
            })),
          });

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Түгээмэл асуулт хариулт | Amerik Vitamin"
              description={`Amerik Vitamin-ийн тухай түгээмэл асуулт, хариулт. Хүргэлт ${feeText()}, төлбөр, буцаалт, захиалга хянах.`}
              canonical="/faq"
              jsonLd={jsonLd()}
            />
            <Header />

            <main class="mx-auto w-full max-w-2xl flex-1 px-4 pb-12 pt-5">
              <header class="mb-8">
                <a href="/" class="text-[15px] font-medium text-ink-muted">
                  ← Дэлгүүр рүү буцах
                </a>
                <h1 class="mt-3 mid">Түгээмэл асуулт хариулт</h1>
                <p class="mt-2 text-[15px] text-ink-muted">Таны мэдэхийг хүссэн бүх зүйл</p>
              </header>

              <div class="lines overflow-hidden patch">
                <For each={faqs()} keyed={(item) => item.q}>
                  {(item) => (
                    <details class="group">
                      <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left [&::-webkit-details-marker]:hidden">
                        <span class="text-[15px] font-semibold leading-snug text-ink">
                          {item().q}
                        </span>
                        <span
                          aria-hidden="true"
                          class="shrink-0 text-[18px] leading-none text-ink-muted"
                        >
                          +
                        </span>
                      </summary>
                      <div class="px-5 pb-5">
                        <p class="text-[15px] leading-relaxed text-ink-muted">{item().a}</p>
                      </div>
                    </details>
                  )}
                </For>
              </div>

              <section class="mt-6 patch p-5">
                <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 class="text-[19px] font-extrabold tracking-tight">Асуулт байна уу?</h2>
                    <p class="mt-1 text-[15px] text-ink-muted">
                      Манай Facebook хуудас эсвэл холбоо барих хуудсаар мессеж бичээрэй.
                    </p>
                  </div>
                  <div class="flex shrink-0 flex-wrap gap-2">
                    <a href="/order-tracking" class="inkbtn">
                      Захиалга хянах
                    </a>
                    <a
                      href={FACEBOOK_PAGE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inkbtn"
                    >
                      Facebook мессеж
                    </a>
                  </div>
                </div>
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
