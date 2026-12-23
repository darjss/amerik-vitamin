import { InfoPage } from "../components/InfoPage";

import { FACEBOOK_PAGE_URL, INSTAGRAM_URL, SUPPORT_EMAIL } from "../lib/seo";
import { formatCutoffTime } from "../lib/store-format";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

export default function ContactPage() {
  return (
    <InfoPage
      title="Бидэнтэй холбогдох"
      lead="Асуулт, захиалгын талаар Facebook хуудсаар бидэнд мессеж бичээрэй"
      seoTitle="Бидэнтэй холбогдох | Amerik Vitamin"
      seoDescription={() =>
        "Amerik Vitamin - бидэнтэй холбогдох мэдээлэл. Facebook хуудас, Instagram, и-мэйл."
      }
      canonical="/contact"
    >
      {(config) => (
        <div class="space-y-5">
          <Patch pad="none" rows class="overflow-hidden">
            <a
              href={FACEBOOK_PAGE_URL}
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center justify-between gap-4 p-5"
            >
              <div>
                <div class="text-lg font-black tracking-tight">Facebook / Messenger</div>
                <div class="mt-0.5 text-md font-bold">Amerik Vitamin</div>
                <p class="mt-0.5 text-base text-ink-muted">
                  Захиалга, хүргэлт, бүтээгдэхүүний асуултад хамгийн хурдан хариулна
                </p>
              </div>
              <span class="shrink-0 text-lg text-ink-muted">→</span>
            </a>

            <a
              href={INSTAGRAM_URL}
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center justify-between gap-4 p-5"
            >
              <div>
                <div class="text-lg font-black tracking-tight">Instagram</div>
                <div class="mt-0.5 text-md font-bold">@amerikhunsbaraa</div>
                <p class="mt-0.5 text-base text-ink-muted">Шинэ ирсэн бүтээгдэхүүний мэдээлэл</p>
              </div>
              <span class="shrink-0 text-lg text-ink-muted">→</span>
            </a>

            <a href={`mailto:${SUPPORT_EMAIL}`} class="flex items-center justify-between gap-4 p-5">
              <div>
                <div class="text-lg font-black tracking-tight">И-мэйл</div>
                <div class="mt-0.5 text-md font-bold">{SUPPORT_EMAIL}</div>
                <p class="mt-0.5 text-base text-ink-muted">Бичгээр хүсэлт илгээх</p>
              </div>
              <span class="shrink-0 text-lg text-ink-muted">→</span>
            </a>

            <a href="/shipping" class="flex items-center justify-between gap-4 p-5">
              <div>
                <div class="text-lg font-black tracking-tight">Хүргэлт</div>
                <div class="mt-0.5 text-md font-bold">Улаанбаатар + Орон нутаг</div>
                <p class="mt-0.5 text-base text-ink-muted">
                  Өдөр бүр {formatCutoffTime(config)} цагаас хойш
                </p>
              </div>
              <span class="shrink-0 text-lg text-ink-muted">→</span>
            </a>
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
