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
  refresh,
  Show,
  untrack,
  useContext,
} from "solid-js";
import BankIcon from "~icons/ph/bank";
import MessengerIcon from "~icons/ph/messenger-logo";
import CoinsIcon from "~icons/ph/hand-coins";
import MapPinIcon from "~icons/ph/map-pin";
import NoteIcon from "~icons/ph/note-pencil";
import PhoneIcon from "~icons/ph/phone";
import PlusIcon from "~icons/ph/plus-bold";
import StoreIcon from "~icons/ph/storefront";

import { ApiClient, digits, money, runEffect } from "@amerik/sdk";
import { buttonClasses, cx } from "@amerik/ui";

import { NavBar } from "../../components/Bars";
import { Cart } from "../../components/Cart";
import { Tile } from "../../components/Photos";
import { GridSkeleton } from "../../components/Skeletons";
import { Dock, Pill, Problem, SaveButton, Segmented } from "../../components/Ui";
import type { Icon } from "../../components/Ui";
import { ProductPicker } from "../../features/orders/ProductPicker";
import { Reads } from "../../lib/reads";
import { sourceText } from "../../lib/words";
import { createApiWrite } from "../../lib/writes";

const sources = [
  ["messenger_human", sourceText.messenger_human, MessengerIcon],
  ["phone", sourceText.phone, PhoneIcon],
  ["walk_in", sourceText.walk_in, StoreIcon],
] satisfies ReadonlyArray<readonly [OrderSource, string, Icon]>;

type Lines = Record<ProductId, { readonly product: ProductRow; readonly quantity: number }>;

const liveProducts = (ids: ReadonlyArray<ProductId>) =>
  ApiClient.use((api) => api.browseProducts({ view: "to_order", ids, limit: ids.length })).pipe(
    Effect.map((list) => list.products),
    Effect.catchCause(() => Effect.succeed([])),
  );

export default function NewOrder() {
  const config = useContext(Reads).storeConfig.createRead(() => []);
  const navigate = useNavigate();

  const [phone, setPhone] = createSignal("");
  const [typedAddress, setAddress] = createSignal<string>();
  const [notes, setNotes] = createSignal("");
  const [source, setSource] = createSignal<OrderSource>("messenger_human");
  const [chosenTerms, setTerms] = createSignal<PaymentTerms>();
  const [choosing, setChoosing] = createSignal(false);
  const [params] = useSearchParams<{ add?: string }>();

  const added = untrack(() =>
    Option.getOrUndefined(Schema.decodeUnknownOption(ProductId)(params.add)),
  );

  const [lines, setLines] = createStore<Lines>({});

  const linked = createMemo(() =>
    runEffect(added === undefined ? Effect.succeed([]) : liveProducts([added])),
  );

  const { send, busy, failed } = createApiWrite();

  const customer = createMemo(() => {
    const typed = phone();

    return runEffect(
      typed.length !== 8
        ? Effect.succeed(undefined)
        : ApiClient.use((api) => api.findCustomer({ phone: typed })).pipe(
            Effect.catchCause(() => Effect.succeed(undefined)),
          ),
    );
  });

  const pastOrders = createMemo(() => {
    const typed = phone();

    return runEffect(
      typed.length !== 8
        ? Effect.succeed([])
        : ApiClient.use((api) => api.listOrders({ phone: typed })).pipe(
            Effect.catchCause(() => Effect.succeed([])),
          ),
    );
  });

  const address = () => typedAddress() ?? customer()?.address ?? "";
  const terms = () => chosenTerms() ?? (source() === "messenger_human" ? "cod" : "prepay");
  const walkIn = () => source() === "walk_in";

  const fee = () =>
    walkIn() ? 0 : source() === "messenger_human" ? config().chatDeliveryFee : config().deliveryFee;

  const quantityOf = (id: ProductId) => lines[id]?.quantity ?? (id === added ? 1 : 0);

  const picked = () =>
    [
      ...linked().map((product) => ({ product, quantity: quantityOf(product.id) })),
      ...Object.values(lines).filter((line) => line.product.id !== added),
    ].filter((line) => line.quantity > 0);

  const before = createMemo(() => {
    const ids = [
      ...new Set(pastOrders().flatMap((order) => order.lines.map((line) => line.productId))),
    ];

    return runEffect(ids.length === 0 ? Effect.succeed([]) : liveProducts(ids));
  });

  const subtotal = () =>
    picked().reduce((sum, line) => sum + line.product.price * line.quantity, 0);

  const add = (product: ProductRow, change: number) =>
    setLines((draft) => {
      draft[product.id] = {
        product,
        quantity: Math.max(0, quantityOf(product.id) + change),
      };
    });

  const missing = () =>
    picked().length === 0
      ? "Бараа сонгоно уу"
      : walkIn() || phone().length === 8
        ? undefined
        : "Утасны дугаар оруулна уу";

  const place = () => {
    const ordered = picked().map(({ product, quantity }) => ({ productId: product.id, quantity }));

    const input: PlaceOrder | undefined = Arr.isArrayNonEmpty(ordered)
      ? {
          phone: phone().length === 8 ? phone() : undefined,
          address: latest(address).trim() || undefined,
          notes: notes().trim() || undefined,
          source: source(),
          terms: terms(),
          fulfillment: walkIn() ? "in_store" : "courier",
          deliveryFee: fee(),
          lines: ordered,
        }
      : undefined;

    return input === undefined
      ? undefined
      : send(
          (api) => api.placeOrder(input),
          (placed) => navigate(`/orders/${placed.orderId}`, { replace: true }),
        );
  };

  return (
    <div class="pb-32 lg:max-w-[780px]">
      <NavBar back="/orders" backLabel="Захиалга" title="Шинэ захиалга" />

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

      <Errored fallback={(error) => <Problem error={error()} retry={() => void refresh(config)} />}>
        <Loading fallback={<GridSkeleton />}>
          <div class="enter">
            <Loading on={phone()} fallback={null}>
              <PastBuys
                products={before()}
                quantityOf={quantityOf}
                onAdd={(product) => add(product, 1)}
              />
            </Loading>

            <Cart
              lines={picked()}
              subtotal={subtotal()}
              fee={fee()}
              walkIn={walkIn()}
              onAdd={add}
            />

            <button
              type="button"
              class={cx(buttonClasses({ wide: true }), "mt-3")}
              onClick={() => setChoosing(true)}
            >
              <PlusIcon class="size-4" />
              Бараа нэмэх
            </button>

            <ProductPicker
              open={choosing()}
              lines={picked()}
              onAdd={(product) => add(product, 1)}
              onClose={() => setChoosing(false)}
            />

            <section class="mt-6">
              <h2 class="h-sec mb-2.5">Төлбөр</h2>
              <Segmented
                options={[
                  ["prepay", "Урьдчилсан", BankIcon],
                  ["cod", "Дараа төлнө", CoinsIcon],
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
  quantityOf: (id: ProductId) => number;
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
                  quantity={props.quantityOf(product().id) || undefined}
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
