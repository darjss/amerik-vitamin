import { money } from "@amerik/sdk/format";
import { createMemo, For, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL, SUPPORT_EMAIL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";

const buildSections = (deliveryFeeText: string, cutoffText: string) =>
  [
    {
      heading: "1. Ерөнхий нөхцөл",
      body: "Amerik Vitamin нь АНУ-аас импортлосон витамин, нэмэлт бүтээгдэхүүнийг Монгол улсын дотоодод хүргэлттэй борлуулдаг онлайн дэлгүүр юм. Энэхүү нөхцөл нь хэрэглэгч, борлуулагч хоёрын хооронд үүсэх харилцааг зохицуулна.",
    },
    {
      heading: "2. Бүтээгдэхүүний мэдээлэл",
      body: "Бүтээгдэхүүний найрлага, хэрэглэх заавар, хадгалах нөхцөлийг сайтар уншиж танилцана уу. Хүнсний нэмэлт нь эмийн орлогч биш гэдгийг анхаарна уу.",
    },
    {
      heading: "3. Захиалга",
      body: "Захиалгыг вэбсайт болон Facebook Messenger-ээр хүлээн авна. Захиалга баталгаажсаны дараа нөөцийн дагуу бэлтгэж илгээнэ.",
    },
    {
      heading: "4. Төлбөр",
      body: "Төлбөрийг банкны дансаар шилжүүлэх эсвэл QPay ашиглан төлнө. Төлбөр баталгаажсаны дараа захиалга хүргэлтэд гарна.",
    },
    {
      heading: "5. Хүргэлт",
      body: `Зөвхөн Монгол улсын дотоодод хүргэлт хийнэ. Стандарт хүргэлтийн хураамж ${deliveryFeeText}. Улаанбаатар хотод өдөр бүр ${cutoffText} цагаас хойш хүргэнэ. Хөдөө орон нутаг руу Замын Унаа-аар илгээдэг бөгөөд тээврийн зардлыг хүлээн авагч хариуцна.`,
    },
    {
      heading: "6. Буцаалт",
      body: "Импортын хүнсний нэмэлт бүтээгдэхүүний онцлогоос шалтгаалан бараа буцаалт болон буцаан олголт хүлээн авдаггүй. Захиалга өгөхөөс өмнө бүтээгдэхүүнээ сайтар сонгоно уу.",
    },
    {
      heading: "7. Хариуцлага",
      body: "Бүтээгдэхүүнийг сав баглаа боодол дээрх зааврын дагуу хэрэглэнэ. Буруу хэрэглэснээс үүдсэн хохиролд хариуцлага хүлээхгүй.",
    },
  ] as const;

export default function TermsOfServicePage() {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();
        const feeText = () => money(current().storeConfig.deliveryFee);
        const cutoffText = () => formatCutoffTime(current().storeConfig);

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Үйлчилгээний нөхцөл | Amerik Vitamin"
              description="Amerik Vitamin-ийн үйлчилгээний нөхцөл. Захиалга, төлбөр, хүргэлт, буцаалтын дүрэм."
              canonical="/terms-of-service"
              noindex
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
                  Үйлчилгээний нөхцөл
                </h1>
                <p class="mt-1.5 text-[14px] text-ink-muted">
                  Энэхүү нөхцөлийг зөвшөөрсний дараа захиалга хийх боломжтой
                </p>
              </header>

              <div class="space-y-4">
                <For
                  each={buildSections(feeText(), cutoffText())}
                  keyed={(section) => section.heading}
                >
                  {(section) => (
                    <section class="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                      <h2 class="text-[15.5px] font-bold text-ink">{section().heading}</h2>
                      <p class="mt-2 text-[14px] leading-relaxed text-ink-muted">
                        {section().body}
                      </p>
                    </section>
                  )}
                </For>

                <section class="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                  <h2 class="text-[15.5px] font-bold text-ink">8. Холбоо барих</h2>
                  <p class="mt-2 text-[14px] leading-relaxed text-ink-muted">
                    Үйлчилгээний нөхцөлтэй холбоотой асуулт байвал бидэнтэй холбогдоно уу.
                  </p>
                  <div class="mt-4 flex flex-wrap gap-2">
                    <a
                      href={`mailto:${SUPPORT_EMAIL}`}
                      class="inline-flex h-10 items-center justify-center rounded-full border border-line bg-canvas px-4 text-[13px] font-semibold text-ink no-underline transition hover:border-ink/30"
                    >
                      {SUPPORT_EMAIL}
                    </a>
                    <a
                      href={FACEBOOK_PAGE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="inline-flex h-10 items-center justify-center rounded-full bg-ink px-4 text-[13px] font-semibold text-surface no-underline transition hover:bg-ink/90"
                    >
                      Facebook хуудас
                    </a>
                  </div>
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
