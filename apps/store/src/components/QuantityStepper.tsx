export function QuantityStepper(props: {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <div class="inline-flex items-center rounded-full border-2 border-line bg-surface font-bold">
      <button
        type="button"
        class="h-10 w-11 text-xl active:scale-90"
        aria-label={`${props.name}, тоо багасгах`}
        onClick={() => props.onChange(props.quantity - 1)}
      >
        −
      </button>
      <span class="min-w-5 text-center tabular-nums">{props.quantity}</span>
      <button
        type="button"
        class="h-10 w-11 text-xl active:scale-90"
        aria-label={`${props.name}, тоо нэмэх`}
        onClick={() => props.onChange(props.quantity + 1)}
      >
        +
      </button>
    </div>
  );
}
