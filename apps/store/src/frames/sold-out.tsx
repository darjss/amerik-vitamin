import type { StoreConfigView, StoreProductCard } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import { toCartProductSeed } from "../lib/cart";
import { formatCutoffTime, nameParts, strengthText, supply } from "../lib/store-format";
import { Blossom } from "../ui/Blossom";
import { Button } from "../ui/Button";
import { PhotoPatch } from "../ui/Photo";
import { Heading } from "../ui/Text";
import { StaticBottleImage } from "./frame-helpers";

const differences = (product: StoreProductCard, match: StoreProductCard) => {
  const [days, matchDays] = [supply(product).days, supply(match).days];

  return [
    product.potency && match.potency
      ? product.potency === match.potency
        ? `Хэмжээ нь адил, ${strengthText(match.potency)}`
        : `Нэг удаад ${strengthText(match.potency)}, дууссан нь ${strengthText(product.potency)}`
      : undefined,
    matchDays && days && matchDays !== days
      ? `${matchDays} хоног хүрнэ, дууссан нь ${days} хоног`
      : matchDays
        ? `${matchDays} хоног хүрнэ`
        : undefined,
  ].flatMap((line) => (line ? [line] : []));
};

function Closest(props: {
  product: StoreProductCard;
  match: StoreProductCard;
  config: StoreConfigView;
}) {
  const title = () => nameParts(props.match);

  return (
    <section
      class="weave stitched relative rounded-cloth bg-butter-soft p-5 shadow-lift outline-accent/30"
      data-hop=""
    >
      <Blossom kind={1} />
      <a href={`/p/${props.match.slug}`} class="flex items-center gap-4">
        <PhotoPatch frame="sticker" class="h-28 w-28 flex-none">
          <StaticBottleImage
            src={props.match.images[0]}
            alt={`${props.match.brandName} ${props.match.name}`}
            width={360}
            priority
          />
        </PhotoPatch>
        <span class="min-w-0">
          <span class="block text-sm font-semibold text-ink-muted">{props.match.brandName}</span>
          <b class="block text-lg font-black leading-tight tracking-tight">{title().name}</b>
          <span class="block text-sm">{title().count}</span>
          <span class="mt-2 flex flex-wrap items-baseline gap-x-2">
            <b class="text-xl font-black leading-tight tracking-tight tabular-nums">
              {money(props.match.price)}
            </b>
            <Show when={supply(props.match).perDay}>
              {(perDay) => <span class="text-sm">өдөрт {money(perDay())}</span>}
            </Show>
          </span>
        </span>
      </a>
      <ul class="mt-4 space-y-2 border-t-2 border-dashed border-accent pt-3 text-base leading-snug">
        <For each={differences(props.product, props.match)} keyed={false}>
          {(line) => <li>{line()}</li>}
        </For>
        <li>{formatCutoffTime(props.config)}-аас өмнө төлбөл өнөөдөр гарна</li>
      </ul>
      <Button class="mt-4 w-full" data-cart-seed={JSON.stringify(toCartProductSeed(props.match))}>
        Үүнийг сагслах
      </Button>
    </section>
  );
}

export function SoldOutTop(props: {
  product: StoreProductCard;
  match: StoreProductCard;
  config: StoreConfigView;
  children: JSX.Element;
}) {
  const title = () => nameParts(props.product);

  return (
    <div class="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-12">
      <div>
        <div class="flex items-center gap-4">
          <PhotoPatch frame="sticker" class="h-24 w-24 flex-none">
            <StaticBottleImage
              src={props.product.images[0]}
              alt={`${props.product.brandName} ${props.product.name}`}
              width={240}
              priority
            />
          </PhotoPatch>
          <div class="min-w-0">
            <a href={`/b/${props.product.brandSlug}`} class="text-sm font-semibold text-ink-muted">
              {props.product.brandName}
            </a>
            <Heading as="h1" size="section">
              {title().name}
            </Heading>
            <p class="text-sm text-ink-muted">{title().count}</p>
            <p class="mt-1 font-bold text-danger">Дууссан</p>
          </div>
        </div>
        <Heading class="mt-6 mb-4">Үүнтэй ойролцоо, бэлэн байгаа</Heading>
        <Closest product={props.product} match={props.match} config={props.config} />
      </div>
      <div class="space-y-5">{props.children}</div>
    </div>
  );
}
