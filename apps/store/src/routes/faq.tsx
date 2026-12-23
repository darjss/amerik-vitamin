import { InfoPage } from "../components/InfoPage";
import type { StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { For } from "solid-js";

import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";
import { ButtonLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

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

const faqJsonLd = (config: StoreConfigView) =>
  JSON.stringify({
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: buildFaqs(money(config.deliveryFee), formatCutoffTime(config)).map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  });

export default function FaqPage() {
  return (
    <InfoPage
      title="Түгээмэл асуулт хариулт"
      lead="Таны мэдэхийг хүссэн бүх зүйл"
      seoTitle="Түгээмэл асуулт хариулт | Amerik Vitamin"
      seoDescription={(config) =>
        `Amerik Vitamin-ийн тухай түгээмэл асуулт, хариулт. Хүргэлт ${money(config.deliveryFee)}, төлбөр, буцаалт, захиалга хянах.`
      }
      canonical="/faq"
      jsonLd={faqJsonLd}
    >
      {(config) => (
        <>
          <Patch pad="none" rows class="overflow-hidden">
            <For
              each={buildFaqs(money(config.deliveryFee), formatCutoffTime(config))}
              keyed={(item) => item.q}
            >
              {(item) => (
                <details class="group">
                  <summary class="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left [&::-webkit-details-marker]:hidden">
                    <span class="text-base font-semibold leading-snug text-ink">{item().q}</span>
                    <span aria-hidden="true" class="shrink-0 text-lg leading-none text-ink-muted">
                      +
                    </span>
                  </summary>
                  <div class="px-5 pb-5">
                    <p class="text-base leading-relaxed text-ink-muted">{item().a}</p>
                  </div>
                </details>
              )}
            </For>
          </Patch>

          <Patch class="mt-6">
            <div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <Heading size="section">Асуулт байна уу?</Heading>
                <p class="mt-1 text-base text-ink-muted">
                  Манай Facebook хуудас эсвэл холбоо барих хуудсаар мессеж бичээрэй.
                </p>
              </div>
              <div class="flex shrink-0 flex-wrap gap-2">
                <ButtonLink tone="ink" href="/order-tracking">
                  Захиалга хянах
                </ButtonLink>
                <ButtonLink
                  tone="ink"
                  href={FACEBOOK_PAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Facebook мессеж
                </ButtonLink>
              </div>
            </div>
          </Patch>
        </>
      )}
    </InfoPage>
  );
}
