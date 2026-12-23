import { InfoPage } from "../components/InfoPage";
import { money } from "@amerik/sdk/format";
import { For } from "solid-js";

import { formatCutoffTime } from "../lib/store-format";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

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
  return (
    <InfoPage
      title="Хүргэлтийн мэдээлэл"
      lead="Зөвхөн Монгол улсын дотоодод хүргэлт хийнэ"
      seoTitle="Хүргэлтийн мэдээлэл | Amerik Vitamin"
      seoDescription={(config) =>
        `Amerik Vitamin - хүргэлтийн бүс, ${money(config.deliveryFee)} хүргэлтийн хураамж, хөдөө рүү хүргэлт. Зөвхөн Монгол улсын дотоодод.`
      }
      canonical="/shipping"
    >
      {(config) => (
        <div class="space-y-5">
          <Patch>
            <div class="text-lg font-black tracking-tight">Стандарт хүргэлтийн хураамж</div>
            <div class="mt-1 text-lg font-bold tabular-nums tracking-tight text-ink">
              {money(config.deliveryFee)}
            </div>
            <p class="mt-1 text-base text-ink-muted">
              Улаанбаатар хот болон орон нутгийн бүх захиалгад ижил хураамж захиалгын дүн дээр
              нэмэгдэнэ.
            </p>
          </Patch>

          <Patch pad="none" rows class="overflow-hidden">
            <For
              each={buildDeliveryItems(money(config.deliveryFee), formatCutoffTime(config))}
              keyed={(item) => item.title}
            >
              {(item) => (
                <div class="p-5">
                  <Heading size="label">{item().title}</Heading>
                  <p class="mt-2 text-base leading-relaxed text-ink-muted">{item().desc}</p>
                </div>
              )}
            </For>
          </Patch>

          <Patch>
            <Heading size="label">Чухал анхааруулга</Heading>
            <ul class="mt-2 list-disc space-y-2 pl-5 text-base leading-relaxed text-ink">
              <li>
                Хүргэлт <strong>зөвхөн Монгол улсын дотоодод</strong> хийгдэнэ.
              </li>
              <li>Олон улсын хүргэлт хийдэггүй.</li>
              <li>
                Хөдөө рүү хүргэхдээ Замын Унаа-аар илгээдэг бөгөөд тээврийн зардлыг хүлээн авагч
                хариуцна.
              </li>
              <li class="tabular-nums">
                Хүргэлтийн хураамж ({money(config.deliveryFee)}) захиалгын дүн дээр нэмэгдэнэ.
              </li>
            </ul>
          </Patch>
        </div>
      )}
    </InfoPage>
  );
}
