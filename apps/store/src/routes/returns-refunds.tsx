import { InfoPage } from "../components/InfoPage";
import { For } from "solid-js";

import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

const REASONS = [
  "Бүтээгдэхүүнүүд маань АНУ-аас импортлосон бүтээгдэхүүнүүд юм.",
  "Хүнсний нэмэлт бүтээгдэхүүн нь нээсний дараа буцааж борлуулах боломжгүй байдаг.",
  "Импортын барааны онцлогоос шалтгаалан буцаалт хүлээн авах боломжгүй.",
] as const;

export default function ReturnsRefundsPage() {
  return (
    <InfoPage
      title="Буцаалт ба Буцаан олголт"
      lead="Бид бараа буцаалт хүлээн авдаггүй"
      seoTitle="Буцаалт ба Буцаан олголт | Amerik Vitamin"
      seoDescription={() =>
        "Amerik Vitamin-ийн бараа буцаалт, буцаан олголтын бодлого. Бид бараа буцаалт хүлээн авдаггүй."
      }
      canonical="/returns-refunds"
      noindex
    >
      {() => (
        <div class="space-y-5">
          <Patch>
            <Heading size="section">Яагаад буцаалт хүлээн авдаггүй вэ?</Heading>
            <ul class="mt-3 space-y-2 text-base leading-relaxed text-ink-muted">
              <For each={REASONS} keyed={false}>
                {(reason) => (
                  <li class="flex items-start gap-2">
                    <span class="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
                    <span>{reason()}</span>
                  </li>
                )}
              </For>
            </ul>
          </Patch>

          <Patch>
            <Heading size="label">Бүтээгдэхүүнээ сайтар сонгоно уу</Heading>
            <p class="mt-2 text-base leading-relaxed text-ink">
              Захиалга өгөхөөс өмнө бүтээгдэхүүний тайлбар, найрлага, хэмжээг сайтар уншиж, өөртөө
              тохирох эсэхийг нягтлан шалгана уу. Асуулт байвал{" "}
              <TextLink href="/contact">холбоо барих</TextLink> хуудсаар бидэнд хандана уу.
            </p>
          </Patch>

          <Patch>
            <Heading size="section">Буцаан олголт</Heading>
            <p class="mt-2 text-base leading-relaxed text-ink-muted">
              Бид <strong class="text-ink">буцаан олголт хийдэггүй</strong>. Төлбөр төлсний дараа
              захиалгыг цуцлах боломжгүй. Хэрэв бүтээгдэхүүний чанартай холбоотой асуудал гарвал{" "}
              <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                Facebook хуудсаар
              </TextLink>{" "}
              бидэнтэй холбогдож шийдвэрлүүлэх боломжтой.
            </p>
          </Patch>
        </div>
      )}
    </InfoPage>
  );
}
