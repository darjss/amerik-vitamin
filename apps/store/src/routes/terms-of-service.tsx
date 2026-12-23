import { InfoPage } from "../components/InfoPage";
import { money } from "@amerik/sdk/format";
import { For } from "solid-js";

import { FACEBOOK_PAGE_URL, SUPPORT_EMAIL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";
import { ButtonLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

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
  return (
    <InfoPage
      title="Үйлчилгээний нөхцөл"
      lead="Энэхүү нөхцөлийг зөвшөөрсний дараа захиалга хийх боломжтой"
      seoTitle="Үйлчилгээний нөхцөл | Amerik Vitamin"
      seoDescription={() =>
        "Amerik Vitamin-ийн үйлчилгээний нөхцөл. Захиалга, төлбөр, хүргэлт, буцаалтын дүрэм."
      }
      canonical="/terms-of-service"
      noindex
    >
      {(config) => (
        <div class="space-y-4">
          <For
            each={buildSections(money(config.deliveryFee), formatCutoffTime(config))}
            keyed={(section) => section.heading}
          >
            {(section) => (
              <Patch>
                <Heading size="label">{section().heading}</Heading>
                <p class="mt-2 text-base leading-relaxed text-ink-muted">{section().body}</p>
              </Patch>
            )}
          </For>

          <Patch>
            <Heading size="label">8. Холбоо барих</Heading>
            <p class="mt-2 text-base leading-relaxed text-ink-muted">
              Үйлчилгээний нөхцөлтэй холбоотой асуулт байвал бидэнтэй холбогдоно уу.
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <ButtonLink tone="ink" href={`mailto:${SUPPORT_EMAIL}`}>
                {SUPPORT_EMAIL}
              </ButtonLink>
              <ButtonLink
                tone="ink"
                href={FACEBOOK_PAGE_URL}
                target="_blank"
                rel="noopener noreferrer"
              >
                Facebook хуудас
              </ButtonLink>
            </div>
          </Patch>
        </div>
      )}
    </InfoPage>
  );
}
