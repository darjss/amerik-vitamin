import type { StoreConfigView } from "@amerik/contracts";
import { For } from "solid-js";

import { InfoPage } from "../components/InfoPage";
import { FACEBOOK_PAGE_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

const buildContacts = (config: StoreConfigView) => [
  {
    href: FACEBOOK_PAGE_URL,
    newTab: true,
    title: "Facebook / Messenger",
    name: "Amerik Vitamin",
    note: "Захиалга, хүргэлт, бүтээгдэхүүний асуултад хамгийн хурдан хариулна",
  },
  {
    href: INSTAGRAM_URL,
    newTab: true,
    title: "Instagram",
    name: "@amerikhunsbaraa",
    note: "Шинэ ирсэн бүтээгдэхүүний мэдээлэл",
  },
  {
    href: `mailto:${SUPPORT_EMAIL}`,
    title: "И-мэйл",
    name: SUPPORT_EMAIL,
    note: "Бичгээр хүсэлт илгээх",
  },
  {
    href: "/shipping",
    title: "Хүргэлт",
    name: "Улаанбаатар + Орон нутаг",
    note: `Өдөр бүр ${formatCutoffTime(config)} цагаас хойш`,
  },
];

export default function ContactPage() {
  return (
    <InfoPage
      title="Бидэнтэй холбогдох"
      lead="Асуулт, захиалгын талаар Facebook хуудсаар бидэнд мессеж бичээрэй"
      seoDescription={() =>
        "Amerik Vitamin - бидэнтэй холбогдох мэдээлэл. Facebook хуудас, Instagram, и-мэйл."
      }
      canonical="/contact"
    >
      {(config) => (
        <div class="space-y-5">
          <Patch pad="none" rows class="overflow-hidden">
            <For each={buildContacts(config)} keyed={(contact) => contact.title}>
              {(contact) => (
                <a
                  href={contact().href}
                  target={contact().newTab ? "_blank" : undefined}
                  rel={contact().newTab ? "noopener noreferrer" : undefined}
                  class="flex items-center justify-between gap-4 p-5"
                >
                  <div>
                    <div class="text-lg font-black tracking-tight">{contact().title}</div>
                    <div class="mt-0.5 text-md font-bold">{contact().name}</div>
                    <p class="mt-0.5 text-base text-ink-muted">{contact().note}</p>
                  </div>
                  <span class="shrink-0 text-lg text-ink-muted">→</span>
                </a>
              )}
            </For>
          </Patch>

          <Patch>
            <Heading size="label">Чухал мэдэгдэл</Heading>
            <p class="mt-2 text-base leading-relaxed text-ink">
              Бид <strong>зөвхөн Монгол улсын дотоодод</strong> хүргэлт хийдэг. Олон улсын хүргэлт
              хийдэггүй. Бараа буцаах, мөнгө буцаан олгох боломжгүй тул бүтээгдэхүүнээ сайтар
              сонгоно уу.
            </p>
          </Patch>
        </div>
      )}
    </InfoPage>
  );
}
