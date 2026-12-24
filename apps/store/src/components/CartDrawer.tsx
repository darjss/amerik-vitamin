import type { ProductId, StoreConfigView } from "@amerik/contracts";
import { money } from "@amerik/sdk/format";
import { createSignal, For, Show } from "solid-js";

import type { CartProductSeed } from "../lib/cart";
import { useCart } from "../lib/cart";
import { bundleQuote } from "../lib/store-format";
import { ButtonLink } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Heading } from "../ui/Text";
import { Art } from "./Art";
import { BagMouth, toBottle } from "./Bag";
import { CartTotals } from "./CartLines";
import { QuantityStepper } from "./QuantityStepper";

const HOP = [
  { transform: "none" },
  { transform: "translateY(-26%) rotate(5deg)", offset: 0.35 },
  { transform: "translateY(4%) scale(1.05, .93)", offset: 0.72 },
  { transform: "none" },
];

const SINK = [
  { transform: "none" },
  { transform: "translateY(14%) scale(1.04, .94)", offset: 0.4 },
  { transform: "none" },
];

const REFUSE = [
  { transform: "none" },
  { transform: "translateX(-9%) rotate(-5deg)", offset: 0.25 },
  { transform: "translateX(9%) rotate(5deg)", offset: 0.6 },
  { transform: "none" },
];

const BUMP = [
  { transform: "none" },
  { transform: "translateY(5px) scale(1.008, .99)", offset: 0.4 },
  { transform: "none" },
];

const isCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const play = (element: Element | null | undefined, frames: Keyframe[], delay = 0) =>
  element && !isCalm()
    ? element.animate(frames, { duration: 380, delay, easing: "ease-out" })
    : undefined;

export function CartDrawer(props: { config?: StoreConfigView }) {
  const cart = useCart();
  const [picked, setPicked] = createSignal<ProductId>();
  const summary = () => (props.config ? cart.totals(props.config) : undefined);
  const filled = () => cart.state.items.length > 0;

  let bag!: HTMLDivElement;
  let front!: HTMLDivElement;
  let lifted!: HTMLDivElement;

  const slotOf = (id: ProductId) => bag.querySelector(`[data-bottle="${id}"]`);

  const lineOf = (id: ProductId) => front.querySelector(`[data-line="${id}"]`);

  const liftOut = (slot: Element) => {
    const copy = slot.cloneNode(true);

    const _leaving =
      copy instanceof HTMLElement
        ? (copy.classList.add("leaving"),
          copy.removeAttribute("data-bottle"),
          copy.addEventListener("animationend", (event) =>
            event.animationName === "leave" ? copy.remove() : undefined,
          ),
          lifted.appendChild(copy))
        : undefined;

    front.focus({ preventScroll: true });
  };

  const change = (product: CartProductSeed, before: number, wanted: number) => {
    const slot = slotOf(product.id);
    const bottle = slot?.querySelector(":scope > span:last-of-type");
    const full = wanted > before && product.stock !== null && before >= product.stock;

    cart.setQuantity(product.id, wanted);
    setPicked(wanted > 0 ? product.id : undefined);

    return wanted <= 0 && slot
      ? liftOut(slot)
      : full
        ? play(bottle, REFUSE)
        : (play(bottle, wanted > before ? HOP : SINK), play(front, BUMP, 220));
  };

  const pick = (id: ProductId) => {
    setPicked((current) => (current === id ? undefined : id));
    lineOf(id)?.scrollIntoView({ block: "nearest", behavior: isCalm() ? "auto" : "smooth" });
  };

  return (
    <Dialog side="bag" title="Таны сагс" open={cart.state.open} onClose={() => cart.closeCart()}>
      {(close) => (
        <div ref={bag} class="flex min-h-0 flex-1 flex-col px-2 pb-2">
          <BagMouth
            class="-mx-2 min-h-[31dvh] flex-1"
            bottles={cart.state.items.map(toBottle)}
            copies={cart.state.items.length > 4 ? 2 : 3}
            picked={picked()}
            onPick={pick}
          >
            <div ref={lifted} class="contents" />
          </BagMouth>
          <div ref={front} tabindex="-1" class="bag-front flex min-h-0 shrink flex-col outline-0">
            <Show
              when={filled()}
              fallback={
                <div class="relative px-2 pt-6 pb-2 text-center">
                  <Art
                    name="s6"
                    width={300}
                    height={214}
                    eager
                    class="absolute bottom-full left-1/2 -mb-3 -ml-23 w-46 origin-bottom animate-peek"
                  />
                  <Heading>Сагс хоосон байна</Heading>
                  <p class="mt-1 mb-4 text-base text-ink-muted">Сонгосон бараа чинь энд орно.</p>
                  <ButtonLink href="/c/all" onClick={close}>
                    Бараа харах
                  </ButtonLink>
                </div>
              }
            >
              <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5">
                <ul>
                  <For each={cart.state.items} keyed={(item) => item.product.id}>
                    {(item) => {
                      const full = () => item().product.price * item().quantity;

                      const quote = () =>
                        props.config
                          ? bundleQuote(item().product.price, item().quantity, props.config)
                          : undefined;

                      return (
                        <li
                          data-line={item().product.id}
                          class={[
                            "-mx-1.5 rounded-cloth border-b-2 border-dashed border-line px-1.5 py-2 transition-colors duration-300",
                            { "bg-butter/60": picked() === item().product.id },
                          ]}
                        >
                          <a
                            href={`/p/${item().product.slug}`}
                            onClick={close}
                            class="line-clamp-2 text-base leading-snug font-semibold"
                          >
                            {item().product.nameMn}
                          </a>
                          <div class="mt-1 flex items-center justify-between gap-2">
                            <QuantityStepper
                              name={item().product.nameMn}
                              quantity={item().quantity}
                              onChange={(quantity) =>
                                change(item().product, item().quantity, quantity)
                              }
                            />
                            <div class="text-right leading-tight tabular-nums">
                              <b class="text-md">{money(quote()?.total ?? full())}</b>
                              <Show when={(quote()?.saved ?? 0) > 0}>
                                <div class="text-xs text-ink-muted">
                                  <s>{money(full())}</s> −{quote()?.discountPct}%
                                </div>
                              </Show>
                            </div>
                          </div>
                        </li>
                      );
                    }}
                  </For>
                </ul>
                <Show when={props.config}>
                  {(config) => (
                    <p class="py-2.5 text-sm text-ink-muted">
                      Нэг барааг 2 ширхэг авбал −{config().bundle2DiscountPct}%, 3-аас дээш бол −
                      {config().bundle3DiscountPct}%.
                    </p>
                  )}
                </Show>
              </div>
              <div class="mx-1.5 space-y-2.5 border-t-2 border-dashed border-accent/50 pt-2.5">
                <Show when={summary()}>{(totals) => <CartTotals tight totals={totals()} />}</Show>
                <ButtonLink href="/checkout" onClick={close}>
                  Захиалах
                </ButtonLink>
              </div>
            </Show>
          </div>
        </div>
      )}
    </Dialog>
  );
}
