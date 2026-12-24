import type { ResolvedPaymentLink } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { createMemo, createSignal, Errored, For, Loading, onSettled } from "solid-js";

import { orderPhotosAction } from "../frames/store-actions";
import { formatCutoffTime } from "../lib/store-format";
import { ButtonLink } from "../ui/Button";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";
import { Art } from "./Art";
import { BagMouth } from "./Bag";

type PaidLink = Pick<ResolvedPaymentLink, "order" | "storeConfig">;

const TIED_KEY = "amerik.store.tied";

const tiedBefore = (order: string) => {
  try {
    const seen = sessionStorage.getItem(TIED_KEY) === order;
    sessionStorage.setItem(TIED_KEY, order);

    return seen;
  } catch {
    return false;
  }
};

function TiedBag(props: { order: PaidLink["order"]; photos: ReadonlyMap<string, string | null> }) {
  const [still, setStill] = createSignal(false);

  const bottles = () =>
    props.order.lines.map((line) => ({
      id: line.productId,
      name: line.nameMn,
      image: props.photos.get(line.productId) ?? null,
      quantity: line.quantity,
    }));

  onSettled(() => {
    setStill(tiedBefore(String(props.order.number)));
  });

  return (
    <div class={["tying relative mx-auto h-72 w-64", { still: still() }]} aria-hidden="true">
      <Art
        name="cheer"
        width={240}
        height={228}
        eager
        class="cheer absolute bottom-42 left-1/2 -ml-17 w-34 origin-bottom animate-peek"
      />
      <img
        src="/sewn/bag-tied.avif"
        alt=""
        width={449}
        height={361}
        class="tied absolute bottom-0 left-1/2 -ml-34 h-auto w-68 max-w-none"
      />
      <div class="packing absolute inset-0 flex flex-col">
        <BagMouth class="flex-1" bottles={bottles()} copies={2} late={150} />
        <div class="bag-front h-21" />
      </div>
      <svg
        class="cinch absolute -bottom-1 -left-3 w-70 overflow-visible"
        viewBox="0 0 200 120"
        fill="none"
      >
        <path pathLength="1" d="M4 62Q100 54 196 62" />
        <path pathLength="1" d="M100 4v114" />
        <path
          pathLength="1"
          d="M100 60C62 22 34 44 58 60S92 64 100 60C138 22 166 44 142 60S108 64 100 60M100 60L78 92M100 60L122 92"
        />
      </svg>
    </div>
  );
}

function PackedBag(props: { order: PaidLink["order"] }) {
  const photos = createMemo(async () => {
    const found = await orderPhotosAction(props.order.lines.map((line) => line.productId));

    return new Map(found.map((photo) => [photo.id, photo.image]));
  });

  return (
    <Errored fallback={() => <TiedBag order={props.order} photos={new Map()} />}>
      <Loading fallback={<div class="h-72" />}>
        <TiedBag order={props.order} photos={photos()} />
      </Loading>
    </Errored>
  );
}

export function PaidOrder(props: { link: PaidLink; beforeCutoff: boolean; trackingHref: string }) {
  const order = () => props.link.order;
  const total = () => money(order().paid > 0 ? order().paid : order().total);

  return (
    <section class="space-y-4">
      <Patch class="overflow-clip">
        <PackedBag order={order()} />
        <div class="mt-4 text-center">
          <Heading as="h1">Төлбөр баталгаажлаа</Heading>
          <p class="mt-1 text-base text-ink-muted tabular-nums">
            Захиалга #{order().number} · {total()}
          </p>
        </div>

        <p class="mt-4 text-center text-md">
          {order().fulfillment === "pickup"
            ? "Таны захиалга савлагаанд орлоо. Ирж авах хаяг, цагийг бид утсаар эсвэл Facebook хуудсаар тохирно."
            : props.beforeCutoff
              ? `Таны захиалга савлагаанд орлоо. ${formatCutoffTime(props.link.storeConfig)} хүртэл баталгаажсан тул өнөөдөр хүргэлтэнд гарна.`
              : `Таны захиалга савлагаанд орлоо. Маргааш хүргэлтэнд гарна.`}
        </p>

        <ButtonLink href={props.trackingHref} class="mt-5 w-full">
          Захиалгаа хянах
        </ButtonLink>
      </Patch>

      <Patch>
        <Heading size="section">Захиалгын бүтээгдэхүүн</Heading>
        <ul class="mt-2 divide-y-2 divide-dashed divide-line text-base">
          <For each={order().lines} keyed={(line) => line.productId}>
            {(line) => (
              <li class="flex items-center justify-between gap-3 py-2">
                <span class="min-w-0 flex-1 text-ink">
                  {line().quantity}× {line().nameMn}
                </span>
                <span class="shrink-0 font-semibold tabular-nums text-ink">
                  {money(line().unitPrice * line().quantity)}
                </span>
              </li>
            )}
          </For>
        </ul>
        <div class="mt-2 space-y-1 border-t border-line pt-2 text-base tabular-nums">
          <div class="flex justify-between text-ink-muted">
            <span>{order().fulfillment === "pickup" ? "Ирж авах" : "Хүргэлт"}</span>
            <span>{money(order().deliveryFee)}</span>
          </div>
          <div class="flex justify-between font-bold text-ink">
            <span>Нийт төлсөн</span>
            <span>{total()}</span>
          </div>
        </div>
      </Patch>
    </section>
  );
}
