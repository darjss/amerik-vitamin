import { ProductId } from "@amerik/contracts";
import type { OrderSource, PaymentTerms, PlaceOrder, ProductRow } from "@amerik/contracts";
import { useNavigate, useSearchParams } from "@solidjs/router";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import {
  createMemo,
  createSignal,
  createStore,
  Errored,
  For,
  latest,
  Loading,
  Show,
  untrack,
} from "solid-js";
import BankIcon from "~icons/ph/bank";
import ChatIcon from "~icons/ph/chat-circle";
import CoinsIcon from "~icons/ph/hand-coins";
import SearchIcon from "~icons/ph/magnifying-glass";
import MapPinIcon from "~icons/ph/map-pin";
import NoteIcon from "~icons/ph/note-pencil";
import PhoneIcon from "~icons/ph/phone";
import PlusIcon from "~icons/ph/plus-bold";
import StoreIcon from "~icons/ph/storefront";

import { ApiClient } from "../../api/client";
import { createWrite, runEffect } from "../../api/solid-effect";
import { NavBar } from "../../bars";
import { Cart } from "../../cart";
import { digits, matches, money } from "../../format";
import { Tile } from "../../photos";
import { GridSkeleton } from "../../skeletons";
import { cx } from "../../styles";
import { Dock, Pill, Problem, SaveButton, Segmented } from "../../ui";
import type { Icon } from "../../ui";
import { sourceText } from "../../words";

const sources = [
  ["messenger_human", sourceText.messenger_human, ChatIcon],
  ["phone", sourceText.phone, PhoneIcon],
  ["walk_in", sourceText.walk_in, StoreIcon],
] satisfies ReadonlyArray<readonly [OrderSource, string, Icon]>;

type Quantities = Record<ProductId, number>;

export default function NewOrder() {
  const products = createMemo(() => runEffect(ApiClient.use((api) => api.listProducts())));
  const config = createMemo(() => runEffect(ApiClient.use((api) => api.storeConfig())));
  const navigate = useNavigate();

  const [phone, setPhone] = createSignal("");
  const [typedAddress, setAddress] = createSignal<string>();
  const [notes, setNotes] = createSignal("");
  const [source, setSource] = createSignal<OrderSource>("messenger_human");
  const [terms, setTerms] = createSignal<PaymentTerms>("prepay");
  const [query, setQuery] = createSignal("");
  const [params] = useSearchParams<{ add?: string }>();

  const added = untrack(() =>
    Option.getOrUndefined(Schema.decodeUnknownOption(ProductId)(params.add)),
  );

  const [cart, setCart] = createStore<Quantities>(added === undefined ? {} : { [added]: 1 });

  const { write, busy, failed } = createWrite({
    fallback: "Хадгалж чадсангүй. Дахин оролдоно уу.",
  });

  const customer = createMemo(() => {
    const typed = phone();

    return runEffect(
      typed.length !== 8
        ? Effect.succeed(undefined)
        : ApiClient.use((api) =>
            api
              .findCustomer({ phone: typed })
              .pipe(Effect.catchTag("CustomerNotFound", () => Effect.succeed(undefined))),
          ),
    );
  });

  const pastOrders = createMemo(() => {
    const typed = phone();

    return runEffect(
      typed.length !== 8
        ? Effect.succeed([])
        : ApiClient.use((api) => api.listOrders({ phone: typed })),
    );
  });

  const address = () => typedAddress() ?? customer()?.address ?? "";
  const walkIn = () => source() === "walk_in";
  const fee = () => (walkIn() ? 0 : config().deliveryFee);
  const live = () => products().filter((product) => product.archivedAt === null);

  const picked = () =>
    live().flatMap((product) => {
      const quantity = cart[product.id] ?? 0;

      return quantity > 0 ? [{ product, quantity }] : [];
    });

  const shown = createMemo(() =>
    live()
      .filter((product) => matches(product, query()))
      .toSorted((a, b) => Number(a.stock === 0) - Number(b.stock === 0)),
  );

  const before = () => {
    const ids = new Set(pastOrders().flatMap((order) => order.lines.map((line) => line.productId)));

    return live().filter((product) => ids.has(product.id));
  };

  const subtotal = () =>
    picked().reduce((sum, line) => sum + line.product.price * line.quantity, 0);

  const add = (product: ProductRow, change: number) =>
    setCart((draft) => {
      draft[product.id] = Math.max(0, (draft[product.id] ?? 0) + change);
    });

  const missing = () =>
    picked().length === 0
      ? "Бараа сонгоно уу"
      : walkIn() || phone().length === 8
        ? undefined
        : "Утасны дугаар оруулна уу";

  const place = () => {
    const lines = picked().map(({ product, quantity }) => ({ productId: product.id, quantity }));

    const input: PlaceOrder | undefined = Arr.isArrayNonEmpty(lines)
      ? {
          phone: phone().length === 8 ? phone() : undefined,
          address: latest(address).trim() || undefined,
          notes: notes().trim() || undefined,
          source: source(),
          terms: terms(),
          fulfillment: walkIn() ? "in_store" : "courier",
          deliveryFee: fee(),
          lines,
        }
      : undefined;

    return input === undefined
      ? undefined
      : void write(
          ApiClient.use((api) => api.placeOrder(input)),
          (placed) => navigate(`/orders/${placed.orderId}`, { replace: true }),
        );
  };

  return (
    <div class="pb-32 lg:max-w-[780px]">
      <NavBar back="/orders" backLabel="Захиалга" title="Шинэ захиалга" />

      <Errored fallback={(error) => <Problem error={error()} />}>
        <div class="space-y-4 pt-2">
          <Segmented options={sources} value={source()} onChange={setSource} />
          <ContactFields
            walkIn={walkIn()}
            phone={phone()}
            address={address()}
            notes={notes()}
            orders={customer()?.orders}
            onPhone={setPhone}
            onAddress={setAddress}
            onNotes={setNotes}
          />
        </div>

        <Loading fallback={<GridSkeleton />}>
          <div class="enter">
            <Loading on={phone()} fallback={null}>
              <PastBuys products={before()} cart={cart} onAdd={(product) => add(product, 1)} />
            </Loading>

            <ProductGrid
              products={shown()}
              cart={cart}
              query={query()}
              onQuery={setQuery}
              onAdd={(product) => add(product, 1)}
            />

            <Cart
              lines={picked()}
              subtotal={subtotal()}
              fee={fee()}
              walkIn={walkIn()}
              onAdd={add}
            />

            <section class="mt-6">
              <h2 class="h-sec mb-2.5">Төлбөр</h2>
              <Segmented
                options={[
                  ["prepay", "Урьдчилсан", BankIcon],
                  ["cod", "Хүргэлтээр", CoinsIcon],
                ]}
                value={terms()}
                onChange={setTerms}
              />
            </section>

            <Dock>
              <SaveButton
                failed={failed()}
                disabled={missing() !== undefined || busy()}
                onClick={place}
              >
                {missing() ?? `Захиалга үүсгэх · ${money(subtotal() + fee())}`}
              </SaveButton>
            </Dock>
          </div>
        </Loading>
      </Errored>
    </div>
  );
}

function ContactFields(props: {
  walkIn: boolean;
  phone: string;
  address: string;
  notes: string;
  orders: number | undefined;
  onPhone: (phone: string) => void;
  onAddress: (address: string) => void;
  onNotes: (notes: string) => void;
}) {
  return (
    <div class="card divide overflow-hidden">
      <label class="flex items-center gap-3 px-4 py-3">
        <PhoneIcon class="size-5 flex-none text-ink-3" />
        <input
          inputmode="numeric"
          autocomplete="off"
          aria-label="Утас"
          placeholder={props.walkIn ? "Утас, заавал биш" : "Утас"}
          value={props.phone}
          onInput={(event) => props.onPhone(digits(event.currentTarget.value).slice(-8))}
          class="num min-w-0 flex-1 bg-transparent font-semibold outline-none"
        />
        <Loading on={props.phone} fallback={<span class="text-[12px] text-ink-3">…</span>}>
          <Show when={props.orders}>
            {(orders) => <Pill tone="neutral">{orders() + 1} дахь</Pill>}
          </Show>
        </Loading>
      </label>
      <Show when={!props.walkIn}>
        <label class="flex items-start gap-3 px-4 py-3">
          <MapPinIcon class="mt-0.5 size-5 flex-none text-ink-3" />
          <Loading
            on={props.phone}
            fallback={<span class="flex-1 text-[13.5px] text-ink-3">Хаяг хайж байна…</span>}
          >
            <textarea
              rows={2}
              aria-label="Хаяг"
              placeholder="Хаяг"
              value={props.address}
              onInput={(event) => props.onAddress(event.currentTarget.value)}
              class="min-w-0 flex-1 resize-none bg-transparent outline-none"
            />
          </Loading>
        </label>
      </Show>
      <label class="flex items-center gap-3 px-4 py-3">
        <NoteIcon class="size-5 flex-none text-ink-3" />
        <input
          aria-label="Тэмдэглэл"
          placeholder="Тэмдэглэл: орцны код, залгах"
          value={props.notes}
          onInput={(event) => props.onNotes(event.currentTarget.value)}
          class="min-w-0 flex-1 bg-transparent outline-none"
        />
      </label>
    </div>
  );
}

function PastBuys(props: {
  products: ReadonlyArray<ProductRow>;
  cart: Quantities;
  onAdd: (product: ProductRow) => void;
}) {
  return (
    <Show when={props.products.length > 0}>
      <section class="mt-6">
        <h2 class="h-sec mb-2.5">Өмнө авсан</h2>
        <div class="scroll-x flex gap-2.5 pb-1">
          <For each={props.products} keyed={(product) => product.id}>
            {(product) => (
              <button
                type="button"
                onClick={() => props.onAdd(product())}
                class="card flex flex-none items-center gap-2.5 p-2 pr-3 text-left transition-transform active:scale-[0.97]"
              >
                <Tile
                  product={product()}
                  size={44}
                  quantity={props.cart[product().id] || undefined}
                  ring="card"
                  still
                />
                <span>
                  <span class="block text-[14px] font-semibold">{product().name}</span>
                  <span class="num text-[12.5px] text-ink-2">{money(product().price)}</span>
                </span>
                <span class="grid size-8 place-items-center rounded-full bg-sunk">
                  <PlusIcon class="size-4" />
                </span>
              </button>
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

function ProductGrid(props: {
  products: ReadonlyArray<ProductRow>;
  cart: Quantities;
  query: string;
  onQuery: (query: string) => void;
  onAdd: (product: ProductRow) => void;
}) {
  return (
    <section class="mt-6">
      <h2 class="h-sec mb-2.5">Бараа</h2>
      <label class="field mb-3">
        <SearchIcon class="size-4 flex-none text-ink-3" />
        <input
          type="search"
          placeholder="Бараа хайх"
          value={props.query}
          onInput={(event) => props.onQuery(event.currentTarget.value)}
        />
      </label>
      <div class="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-4">
        <For each={props.products} keyed={(product) => product.id}>
          {(product) => (
            <button
              type="button"
              onClick={() => props.onAdd(product())}
              class={cx(
                "block min-w-0 text-left transition-transform active:scale-[0.96]",
                product().stock === 0 && "opacity-45",
              )}
            >
              <span
                class={cx(
                  "block rounded-[var(--radius)]",
                  (props.cart[product().id] ?? 0) > 0 && "ring-2 ring-ink",
                )}
              >
                <Tile
                  product={product()}
                  quantity={props.cart[product().id] || undefined}
                  still
                  framed
                />
              </span>
              <span class="clamp-2 mt-2 block text-[13.5px] leading-snug font-semibold">
                {product().name}
              </span>
              <span class="block truncate text-[12px] text-ink-3">
                {product().count} ш · {product().brand}
              </span>
              <span class="num mt-0.5 block text-[13.5px] font-bold">
                {product().stock === 0 ? "Дууссан" : money(product().price)}
              </span>
            </button>
          )}
        </For>
      </div>
      <Show when={props.products.length === 0}>
        <p class="py-6 text-center text-[13.5px] text-ink-2">Ийм бараа алга</p>
      </Show>
    </section>
  );
}
