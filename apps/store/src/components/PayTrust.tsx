import { Show } from "solid-js";

import { FACEBOOK_PAGE_URL } from "../lib/seo";
import type { CutoffConfig } from "../lib/store-format";
import { formatCutoffTime } from "../lib/store-format";
import { TextLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";
import { Art } from "./Art";

export function PayTrust(props: { config: CutoffConfig; pickup: boolean; trackingHref: string }) {
  return (
    <Patch>
      <div class="flex items-center gap-4">
        <Art name="walker" width={220} height={273} class="w-16 flex-none" />
        <Heading size="section">Төлсний дараа юу болох вэ?</Heading>
      </div>
      <ul class="mt-3 divide-y-2 divide-dashed divide-line text-base leading-snug">
        <li class="py-3">
          <b class="block text-md">Хэзээ ирэх вэ?</b>
          <Show
            when={props.pickup}
            fallback={
              <>
                {formatCutoffTime(props.config)} цагаас өмнөх захиалгыг өдөрт нь, хойно өгсөн
                захиалгыг маргааш хүргэнэ. <TextLink href="/shipping">Хүргэлтийн нөхцөл</TextLink>
              </>
            }
          >
            Төлбөр орсны дараа бид залгаж, авах хаяг, цагаа тохирно.
          </Show>
        </li>
        <li class="py-3">
          <b class="block text-md">Захиалга хаана явна вэ?</b>
          Төлөвийг нь хэдийд ч{" "}
          <TextLink href={props.trackingHref} rel="nofollow">
            эндээс хараарай
          </TextLink>
          .
        </li>
        <li class="pt-3">
          <b class="block text-md">Асуудал гарвал?</b>
          Чанартай холбоотой асуудлыг{" "}
          <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
            Facebook хуудсаар
          </TextLink>{" "}
          бидэнтэй холбогдож шийдвэрлүүлнэ.{" "}
          <TextLink href="/returns-refunds">Буцаалтын нөхцөл</TextLink>
        </li>
      </ul>
    </Patch>
  );
}
