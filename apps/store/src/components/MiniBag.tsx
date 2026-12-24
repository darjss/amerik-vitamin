import type { useCart } from "../lib/cart";
import { BagFront, BagMouth, toBottle } from "../ui/Bag";

export function MiniBag(props: { items: ReturnType<typeof useCart>["state"]["items"] }) {
  return (
    <>
      <BagMouth class="h-12" bottles={props.items.map(toBottle)} shown={3} late={420} />
      <BagFront slim class="h-6" />
    </>
  );
}
