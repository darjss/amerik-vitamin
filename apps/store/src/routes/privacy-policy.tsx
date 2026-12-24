import { InfoPage } from "../components/InfoPage";
import { For } from "solid-js";

import { FACEBOOK_PAGE_URL, SUPPORT_EMAIL } from "../lib/seo";
import { ButtonLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

const SECTIONS = [
  {
    heading: "1. Мэдээлэл цуглуулах",
    body: "Бид зөвхөн захиалга хийхэд шаардлагатай мэдээллийг цуглуулдаг. Үүнд: утасны дугаар, хүргэлтийн хаяг, захиалгын түүх багтана. Шаардлагагүй хувийн мэдээллийг цуглуулдаггүй.",
  },
  {
    heading: "2. Мэдээллийн ашиглалт",
    body: "Цуглуулсан мэдээллийг зөвхөн захиалгыг боловсруулах, хүргэлт хийх, төлбөр баталгаажуулах зорилгоор ашиглана. Бид таны мэдээллийг гуравдагч этгээдэд худалдах, шилжүүлэхгүй.",
  },
  {
    heading: "3. Хөтөчийн хадгалалт ба хэмжилт",
    body: "Таны сагс болон дараагийн захиалгад бөглөх утас, хаягийг таны төхөөрөмж дээр хадгална. Үйлчилгээг сайжруулах, сурталчилгааны үр дүнг хэмжих зорилгоор аналитик хэрэгсэл ашиглаж болно.",
  },
  {
    heading: "4. Мэдээлэл хадгалах",
    body: "Таны мэдээлэл аюулгүй сервер дээр хадгалагдах бөгөөд зөвхөн эрх бүхий үйл ажиллагаанд ашиглагдана.",
  },
] as const;

export default function PrivacyPolicyPage() {
  return (
    <InfoPage
      title="Нууцлалын бодлого"
      lead="Таны мэдээллийн аюулгүй байдал бидний чухал үүрэг"
      seoTitle="Нууцлалын бодлого | Amerik Vitamin"
      seoDescription={() =>
        "Amerik Vitamin-ийн нууцлалын бодлого. Хэрэглэгчийн мэдээлэл хэрхэн хадгалагддаг, хамгаалагддаг талаар."
      }
      canonical="/privacy-policy"
      noindex
    >
      {() => (
        <div class="space-y-4">
          <For each={SECTIONS} keyed={(section) => section.heading}>
            {(section) => (
              <Patch>
                <Heading size="label">{section().heading}</Heading>
                <p class="mt-2 text-base leading-relaxed text-ink-muted">{section().body}</p>
              </Patch>
            )}
          </For>

          <Patch>
            <Heading size="label">5. Холбоо барих</Heading>
            <p class="mt-2 text-base leading-relaxed text-ink-muted">
              Нууцлалын бодлоготой холбоотой асуулт байвал бидэнтэй холбогдоно уу.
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
