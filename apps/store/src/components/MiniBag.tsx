import type { useCart } from "../lib/cart";
import { BagMouth, toBottle } from "./Bag";

export function MiniBag(props: { items: ReturnType<typeof useCart>["state"]["items"] }) {
  return (
    <>
      <BagMouth class="h-12" bottles={props.items.map(toBottle)} shown={3} late={420} />
      <span class="bag-front block h-6 [--rim:7px]" />
    </>
  );
}
