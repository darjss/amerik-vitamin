import { money } from "@amerik/sdk/format";
import { createMemo, For, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { formatCutoffTime } from "../lib/store-format";

const buildDeliveryItems = (deliveryFeeText: string, cutoffText: string) =>
  [
    {
      title: "Улаанбаатар хот",
      desc: `Улаанбаатар хотын бүх дүүрэгт хүргэлт хийнэ. Стандарт хүргэлтийн хураамж ${deliveryFeeText}.`,
    },
    {
      title: "Хөдөө орон нутаг",
      desc: `Аймаг, сумдад Замын Унаа-аар илгээдэг. Хүргэлтийн хураамж ${deliveryFeeText} бөгөөд Замын Унаа тээврийн зардлыг хүлээн авагч хариуцна.`,
    },
    {
      title: "Хүргэлтийн хугацаа",
      desc: `Захиалгыг өдөр бүр ${cutoffText} цагаас хойш хүргэнэ. ${cutoffText} цагаас өмнөх захиалгыг өдөрт нь, хойно өгсөн захиалгыг маргааш хүргэнэ.`,
    },
  ] as const;

export default function ShippingPage() {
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
              title="Хүргэлтийн мэдээлэл | Amerik Vitamin"
              description={`Amerik Vitamin - хүргэлтийн бүс, ${feeText()} хүргэлтийн хураамж, хөдөө рүү хүргэлт. Зөвхөн Монгол улсын дотоодод.`}
              canonical="/shipping"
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
                  Хүргэлтийн мэдээлэл
                </h1>
                <p class="mt-1.5 text-[14px] text-ink-muted">
                  Зөвхөн Монгол улсын дотоодод хүргэлт хийнэ
                </p>
              </header>

              <div class="space-y-5">
                <section class="rounded-2xl border border-line bg-surface p-5 sm:p-6">
                  <div class="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">
                    Стандарт хүргэлтийн хураамж
                  </div>
                  <div class="mt-1 text-[28px] font-bold tabular-nums tracking-tight text-ink">
                    {feeText()}
                  </div>
                  <p class="mt-1 text-[13.5px] text-ink-muted">
                    Улаанбаатар хот болон орон нутгийн бүх захиалгад ижил хураамж захиалгын дүн дээр
                    нэмэгдэнэ.
                  </p>
                </section>

                <section class="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
                  <For
                    each={buildDeliveryItems(feeText(), cutoffText())}
                    keyed={(item) => item.title}
                  >
                    {(item) => (
                      <div class="p-5">
                        <h2 class="text-[15px] font-bold text-ink">{item().title}</h2>
                        <p class="mt-1.5 text-[14px] leading-relaxed text-ink-muted">
                          {item().desc}
                        </p>
                      </div>
                    )}
                  </For>
                </section>

                <section class="rounded-2xl border border-warn/30 bg-warn-soft/70 p-5 sm:p-6">
                  <h2 class="text-[14.5px] font-bold text-ink">Чухал анхааруулга</h2>
                  <ul class="mt-2.5 list-disc space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-ink">
                    <li>
                      Хүргэлт <strong>зөвхөн Монгол улсын дотоодод</strong> хийгдэнэ.
                    </li>
                    <li>Олон улсын хүргэлт хийдэггүй.</li>
                    <li>
                      Хөдөө рүү хүргэхдээ Замын Унаа-аар илгээдэг бөгөөд тээврийн зардлыг хүлээн
                      авагч хариуцна.
                    </li>
                    <li class="tabular-nums">
                      Хүргэлтийн хураамж ({feeText()}) захиалгын дүн дээр нэмэгдэнэ.
                    </li>
                  </ul>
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
