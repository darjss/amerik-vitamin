import { createMemo, For, Loading } from "solid-js";

import { LazyCartDrawer } from "../components/CatalogFrameView";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { SeoHead } from "../components/SeoHead";
import { fetchPublicStoreInfo } from "../frames/info-config";
import { FACEBOOK_PAGE_URL, SUPPORT_EMAIL } from "../lib/seo";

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
    body: "Таны сагсны мэдээллийг зөвхөн таны төхөөрөмж дээр хадгална. Үйлчилгээг сайжруулах, сурталчилгааны үр дүнг хэмжих зорилгоор аналитик хэрэгсэл ашиглаж болно.",
  },
  {
    heading: "4. Мэдээлэл хадгалах",
    body: "Таны мэдээлэл аюулгүй сервер дээр хадгалагдах бөгөөд зөвхөн эрх бүхий үйл ажиллагаанд ашиглагдана.",
  },
] as const;

export default function PrivacyPolicyPage() {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<main class="min-h-dvh bg-canvas" />}>
      {(() => {
        const current = () => info();

        return (
          <div class="flex min-h-dvh flex-col bg-canvas">
            <SeoHead
              title="Нууцлалын бодлого | Amerik Vitamin"
              description="Amerik Vitamin-ийн нууцлалын бодлого. Хэрэглэгчийн мэдээлэл хэрхэн хадгалагддаг, хамгаалагддаг талаар."
              canonical="/privacy-policy"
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
                  Нууцлалын бодлого
                </h1>
                <p class="mt-1.5 text-[14px] text-ink-muted">
                  Таны мэдээллийн аюулгүй байдал бидний чухал үүрэг
                </p>
              </header>

              <div class="space-y-4">
                <For each={SECTIONS} keyed={(section) => section.heading}>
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
                  <h2 class="text-[15.5px] font-bold text-ink">5. Холбоо барих</h2>
                  <p class="mt-2 text-[14px] leading-relaxed text-ink-muted">
                    Нууцлалын бодлоготой холбоотой асуулт байвал бидэнтэй холбогдоно уу.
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
