import { ProductId, stockLevel } from "@amerik/contracts";
import type { ProductDetail, ProductLabel, StockMove } from "@amerik/contracts";
import { useLocation, useParams } from "@solidjs/router";
import * as DateTime from "effect/DateTime";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { createMemo, createSignal, Errored, For, Loading, Show, useContext } from "solid-js";
import ArchiveIcon from "~icons/ph/archive";
import CaretRightIcon from "~icons/ph/caret-right-bold";
import CopyIcon from "~icons/ph/copy-bold";
import HashIcon from "~icons/ph/hash";
import PackageIcon from "~icons/ph/package";
import PencilIcon from "~icons/ph/pencil-simple";
import BagIcon from "~icons/ph/shopping-bag-open";
import TagIcon from "~icons/ph/tag";

import { ApiClient, createWrite, money, responsiveImageProps, runEffect, when } from "@amerik/sdk";
import type { Failure } from "@amerik/sdk";

import { NavBar } from "../../components/Bars";
import { Zoom } from "../../components/Photos";
import { useIsOwner } from "../../components/Shell";
import { DetailSkeleton } from "../../components/Skeletons";
import {
  createCopied,
  Drawer,
  Failed,
  Note,
  Pill,
  Problem,
  SaveButton,
  sheetRow,
} from "../../components/Ui";
import type { Icon } from "../../components/Ui";
import { EditProductSheet } from "../../features/products/EditProductSheet";
import {
  FactsTable,
  NumberSheet,
  StockSheet,
  stockText,
  stockTone,
} from "../../features/products/ProductsView";
import type { StockMode } from "../../features/products/ProductsView";
import { preloadWith, Reads } from "../../lib/reads";
import { button, cx } from "../../lib/styles";
import { copyText, formText, reasonText } from "../../lib/words";

export const route = {
  preload: preloadWith((reads, { params }) => {
    reads.product.preload(params.id);
    reads.catalogOptions.preload();
  }),
};

type SheetKind = StockMode | "price" | "menu" | "edit";

export default function ProductPage() {
  const params = useParams();
  const location = useLocation();
  const isOwner = useIsOwner();
  const productId = () => Schema.decodeUnknownSync(ProductId)(params.id);

  const back = () => {
    const state = location.state;

    return Predicate.hasProperty(state, "back") && Predicate.isString(state.back)
      ? state.back
      : "/products";
  };

  const reads = useContext(Reads);
  const product = reads.product.createRead(() => [params.id]);
  const options = reads.catalogOptions.createLazyRead(() => []);
  const allProducts = reads.products.createLazyRead(() => []);

  const now = createMemo(() => runEffect(DateTime.nowAsDate));
  const [sheet, setSheet] = createSignal<SheetKind>();
  const { write, busy, failed, setFailed } = createWrite({ source: product });

  const locked = () => busy() || reads.product.isOld(product());

  const open = (next: SheetKind | undefined) => {
    setFailed(undefined);
    setSheet(next);
  };

  const close = () => open(undefined);

  const stockMode = () => {
    const current = sheet();

    return current === "count" || current === "receive" ? current : undefined;
  };

  return (
    <div class="pb-16 lg:max-w-[760px]">
      <Errored fallback={(error) => <Problem error={error()} />}>
        <Loading fallback={<DetailSkeleton />}>
          <div class="enter">
            <NavBar
              back={back()}
              backLabel="Бараа"
              title={product().brand}
              onMore={isOwner() ? () => open("menu") : undefined}
            />

            <div class="space-y-4">
              <Gallery product={product()} />
              <Heading product={product()} />
              <StockPanel product={product()} isOwner={isOwner()} onOpen={open} />
              <Facts product={product()} isOwner={isOwner()} onEdit={() => open("edit")} />
              <Show when={product().label}>{(label) => <Label label={label()} />}</Show>
              <Show when={product().description}>
                {(description) => <Description text={description()} />}
              </Show>
              <History moves={product().moves} now={now()} />
            </div>

            <StockSheet
              product={stockMode() === undefined ? undefined : product()}
              mode={stockMode() ?? "count"}
              busy={locked()}
              failed={failed()}
              onClose={close}
              onCount={(counted) =>
                void write(
                  ApiClient.use((api) => api.countStock({ productId: productId(), counted })),
                  close,
                )
              }
              onReceive={(received) =>
                void write(
                  ApiClient.use((api) => api.receiveStock({ productId: productId(), received })),
                  close,
                )
              }
            />
            <NumberSheet
              open={sheet() === "price"}
              title="Үнэ"
              prompt={`Одоо ${money(product().price)}. Хуучин захиалгын үнэ өөрчлөгдөхгүй.`}
              start={product().price}
              price
              busy={locked()}
              failed={failed()}
              onClose={close}
              onSave={(price) =>
                void write(
                  ApiClient.use((api) => api.setPrice({ productId: productId(), price })),
                  close,
                )
              }
            />
            <MenuSheet
              open={sheet() === "menu"}
              product={product()}
              busy={locked()}
              failed={failed()}
              onClose={close}
              onEdit={() => open("edit")}
              onArchive={(archived) =>
                void write(
                  ApiClient.use((api) => api.archiveProduct({ productId: productId(), archived })),
                  close,
                )
              }
            />
            <EditProductSheet
              open={sheet() === "edit" && !reads.product.isOld(product())}
              product={product()}
              options={options()}
              allProducts={allProducts()}
              busy={locked()}
              failed={failed()}
              onClose={close}
              onSave={(input) =>
                void write(
                  ApiClient.use((api) => api.updateProduct(input)),
                  close,
                )
              }
            />
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function Gallery(props: { product: ProductDetail }) {
  const zoom = useContext(Zoom);
  const several = () => props.product.images.length > 1;

  return (
    <Show
      when={props.product.images.length > 0}
      fallback={<div class="card grid h-40 place-items-center bg-white text-ink-3">Зураггүй</div>}
    >
      <div class="card scroll-x flex snap-x snap-mandatory bg-white">
        <For each={props.product.images}>
          {(src, index) => {
            const attrs = () =>
              responsiveImageProps({
                src,
                width: 640,
                breakpoints: [320, 480, 640, 960],
                sizes: "(max-width: 768px) 85vw, 560px",
                priority: index() === 0,
              });

            return (
              <button
                type="button"
                aria-label={`Зураг ${index() + 1} томоор харах`}
                onClick={() => zoom({ ...props.product, image: src })}
                class={cx(
                  "h-[280px] flex-none cursor-zoom-in snap-start p-4",
                  several() ? "w-[80%]" : "w-full",
                )}
              >
                <img
                  src={attrs().src}
                  srcset={attrs().srcset}
                  sizes={attrs().sizes}
                  alt={`${props.product.brand} ${props.product.name}`}
                  loading={attrs().loading}
                  fetchpriority={attrs().fetchpriority}
                  decoding={attrs().decoding}
                  class="h-full w-full object-contain"
                />
              </button>
            );
          }}
        </For>
      </div>
    </Show>
  );
}

function Heading(props: { product: ProductDetail }) {
  return (
    <div class="px-1">
      <Show when={props.product.archivedAt !== null}>
        <div class="mb-2">
          <Pill tone="neutral">
            <ArchiveIcon class="size-3.5" />
            Архивласан
          </Pill>
        </div>
      </Show>
      <h1 class="text-[22px] leading-7 font-bold tracking-tight">{props.product.nameMn}</h1>
      <p class="mt-1 text-[14px] text-ink-2">{props.product.name}</p>
    </div>
  );
}

function QuickAction(props: { icon: Icon; label: string; onClick?: () => void; href?: string }) {
  return (
    <Show
      when={props.href}
      fallback={
        <button
          type="button"
          onClick={() => props.onClick?.()}
          class="grid justify-items-center gap-1.5 py-3 text-[12.5px] font-semibold transition-transform active:scale-95"
        >
          <span class="grid size-11 place-items-center rounded-full bg-sunk">
            <props.icon class="size-5" />
          </span>
          {props.label}
        </button>
      }
    >
      {(href) => (
        <a
          href={href()}
          class="grid justify-items-center gap-1.5 py-3 text-[12.5px] font-semibold transition-transform active:scale-95"
        >
          <span class="grid size-11 place-items-center rounded-full bg-sunk">
            <props.icon class="size-5" />
          </span>
          {props.label}
        </a>
      )}
    </Show>
  );
}

function StockPanel(props: {
  product: ProductDetail;
  isOwner: boolean;
  onOpen: (sheet: SheetKind) => void;
}) {
  const { copied, copy } = createCopied();
  const level = () => stockLevel(props.product.stock);

  return (
    <div class="space-y-2.5">
      <div class="card divide overflow-hidden">
        <Show
          when={props.isOwner}
          fallback={
            <div class="flex w-full items-center gap-3 px-4 py-3 text-left">
              <span class="flex-1 text-[15px]">Үнэ</span>
              <b class="num text-[16px] font-bold">{money(props.product.price)}</b>
            </div>
          }
        >
          <button
            type="button"
            onClick={() => props.onOpen("price")}
            class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunk/40"
          >
            <span class="flex-1 text-[15px]">Үнэ</span>
            <b class="num text-[16px] font-bold">{money(props.product.price)}</b>
            <CaretRightIcon class="size-4 text-ink-3" />
          </button>
        </Show>
        <button
          type="button"
          onClick={() => props.onOpen("count")}
          class="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-sunk/40"
        >
          <span class="flex-1">
            <span class="block text-[15px]">Үлдэгдэл</span>
            <span class="num block text-[13px] text-ink-3">
              {props.product.sold30 > 0
                ? `30 хоногт ${props.product.sold30} зарсан`
                : "30 хоногт зараагүй"}
            </span>
          </span>
          <Pill tone={stockTone[level()]}>{stockText(props.product.stock)}</Pill>
          <CaretRightIcon class="size-4 text-ink-3" />
        </button>
        <div class={cx("grid px-1", props.isOwner ? "grid-cols-4" : "grid-cols-3")}>
          <QuickAction icon={HashIcon} label="Тоолох" onClick={() => props.onOpen("count")} />
          <QuickAction icon={PackageIcon} label="Ирсэн" onClick={() => props.onOpen("receive")} />
          <Show when={props.isOwner}>
            <QuickAction icon={TagIcon} label="Үнэ" onClick={() => props.onOpen("price")} />
          </Show>
          <Show
            when={props.product.archivedAt === null}
            fallback={
              <Show when={props.isOwner}>
                <QuickAction
                  icon={ArchiveIcon}
                  label="Сэргээх"
                  onClick={() => props.onOpen("menu")}
                />
              </Show>
            }
          >
            <QuickAction
              icon={BagIcon}
              label="Захиалах"
              href={`/orders/new?add=${props.product.id}`}
            />
          </Show>
        </div>
      </div>
      <button
        type="button"
        onClick={() =>
          void copy(`${props.product.brand} ${props.product.name}\n${money(props.product.price)}`)
        }
        class={cx(button({ tone: copied() === "copied" ? "ok" : "plain", wide: true }))}
      >
        <CopyIcon class="size-4" />
        {copyText[copied() ?? "idle"]}
      </button>
    </div>
  );
}

const facts = (product: ProductDetail) =>
  [
    ["Хэлбэр", formText[product.form]],
    ["Тун", product.potency],
    ["Ширхэг", `${product.count}`],
    ["Нэг удаагийн хэмжээ", product.servingSize === null ? null : `${product.servingSize} ш`],
    ["Хэдэн удаа", product.servings === null ? null : `${product.servings}`],
    ["Өдөрт", product.dailyUnits === null ? null : `${product.dailyUnits} ш`],
    ["Амт", product.flavor],
    ["Суурь тос", product.base],
    ["Ангилал", product.category],
    ["Бар код", product.gtin],
  ].flatMap(([label, value]) => (value ? [{ label, value }] : []));

function Facts(props: { product: ProductDetail; isOwner: boolean; onEdit: () => void }) {
  return (
    <section>
      <div class="mb-1.5 flex items-center justify-between px-1">
        <h2 class="label">Мэдээлэл</h2>
        <Show when={props.isOwner}>
          <button type="button" class="btn btn-quiet btn-sm" onClick={() => props.onEdit()}>
            <PencilIcon class="size-4" />
            Засах
          </button>
        </Show>
      </div>
      <dl class="card divide overflow-hidden">
        <For each={facts(props.product)} keyed={(fact) => fact.label}>
          {(fact) => (
            <div class="flex items-center gap-3 px-4 py-2.5">
              <dt class="flex-none text-[14px] text-ink-2">{fact().label}</dt>
              <dd class="num flex-1 text-right text-[14.5px] font-semibold">{fact().value}</dd>
            </div>
          )}
        </For>
      </dl>
    </section>
  );
}

const labelParts = (label: ProductLabel) =>
  [
    ["Бусад найрлага", label.otherIngredients.join(", ")],
    ["Агуулсан", label.allergens.join(", ")],
    ["Агуулаагүй", label.freeOf.join(", ")],
    ["Хэрэглэх заавар", label.suggestedUse],
    ["Анхааруулга", label.warnings],
  ].flatMap(([title, text]) => (text ? [{ title, text }] : []));

function Label(props: { label: ProductLabel }) {
  return (
    <section>
      <h2 class="label mb-1.5 px-1">Найрлага</h2>
      <div class="card grid gap-4 p-4">
        <FactsTable label={props.label} />
        <For each={labelParts(props.label)} keyed={(part) => part.title}>
          {(part) => (
            <div>
              <h3 class="mb-0.5 text-[13.5px] font-bold">{part().title}</h3>
              <p class="text-[14px] text-ink-2">{part().text}</p>
            </div>
          )}
        </For>
        <Show when={props.label.certifications.length > 0}>
          <div class="flex flex-wrap gap-1.5">
            <For each={props.label.certifications} keyed={false}>
              {(certification) => <Pill tone="neutral">{certification()}</Pill>}
            </For>
          </div>
        </Show>
        <a
          href={props.label.source}
          target="_blank"
          rel="noreferrer"
          class="text-[12.5px] text-ink-3 underline"
        >
          Эх сурвалж: {URL.parse(props.label.source)?.hostname ?? props.label.source}
        </a>
      </div>
    </section>
  );
}

function Description(props: { text: string }) {
  return (
    <section>
      <h2 class="label mb-1.5 px-1">Тайлбар</h2>
      <div class="card grid gap-3 p-4 text-[14.5px] leading-relaxed">
        <For each={props.text.split(/\n+/u)}>{(paragraph) => <p>{paragraph}</p>}</For>
      </div>
    </section>
  );
}

function History(props: { moves: ReadonlyArray<StockMove>; now: Date }) {
  return (
    <section>
      <h2 class="label mb-1.5 px-1">Түүх</h2>
      <Show
        when={props.moves.length > 0}
        fallback={<p class="px-1 text-[13.5px] text-ink-3">Хөдөлгөөн алга</p>}
      >
        <div class="card divide overflow-hidden">
          <For each={props.moves} keyed={(move) => move.id}>
            {(move) => <MoveRow move={move()} now={props.now} />}
          </For>
        </div>
      </Show>
    </section>
  );
}

function MoveRow(props: { move: StockMove; now: Date }) {
  const body = () => (
    <>
      <span class="min-w-0 flex-1">
        <span class="block text-[14.5px] font-medium">
          {reasonText[props.move.reason]}
          <Show when={props.move.orderNumber}>{(number) => <> #{number()}</>}</Show>
        </span>
        <span class="num block text-[12.5px] text-ink-3">
          {when(props.move.createdAt, props.now)}
          <Show when={props.move.note}>{(note) => <> · {note()}</>}</Show>
        </span>
      </span>
      <b class={cx("num text-[15px] font-bold", props.move.change > 0 && "text-ok")}>
        {props.move.change > 0
          ? `+${props.move.change}`
          : props.move.change < 0
            ? `−${-props.move.change}`
            : "0"}
      </b>
    </>
  );

  return (
    <Show
      when={props.move.orderId}
      fallback={<div class="flex items-center gap-3 px-4 py-3">{body()}</div>}
    >
      {(orderId) => (
        <a href={`/orders/${orderId()}`} class="flex items-center gap-3 px-4 py-3 hover:bg-sunk/40">
          {body()}
          <CaretRightIcon class="size-4 text-ink-3" />
        </a>
      )}
    </Show>
  );
}

function MenuSheet(props: {
  open: boolean;
  product: ProductDetail;
  busy: boolean;
  failed: Failure | undefined;
  onClose: () => void;
  onEdit: () => void;
  onArchive: (archived: boolean) => void;
}) {
  return (
    <Drawer
      open={props.open}
      title={props.product.nameMn}
      prompt={
        props.product.archivedAt === null ? (
          <Note>Хуучин захиалгууд хэвээр үлдэнэ. Хүссэн үедээ сэргээж болно.</Note>
        ) : (
          "Архивласан бараа жагсаалт болон шинэ захиалгад харагдахгүй."
        )
      }
      onClose={props.onClose}
    >
      <div class="card mb-3 overflow-hidden">
        <button type="button" disabled={props.busy} onClick={() => props.onEdit()} class={sheetRow}>
          <PencilIcon class="size-5" />
          Засах
        </button>
      </div>
      <Show
        when={props.product.archivedAt === null}
        fallback={
          <SaveButton
            failed={props.failed}
            disabled={props.busy}
            onClick={() => props.onArchive(false)}
          >
            Сэргээх
          </SaveButton>
        }
      >
        <Failed failure={props.failed} />
        <div class="card overflow-hidden">
          <button
            type="button"
            disabled={props.busy}
            onClick={() => props.onArchive(true)}
            class={cx(sheetRow, "text-bad")}
          >
            <ArchiveIcon class="size-5" />
            Архивлах
          </button>
        </div>
      </Show>
    </Drawer>
  );
}
