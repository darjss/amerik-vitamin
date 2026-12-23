export function QuantityStepper(props: {
  name: string;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  return (
    <div class="qty">
      <button
        type="button"
        aria-label={`${props.name}, тоо багасгах`}
        onClick={() => props.onChange(props.quantity - 1)}
      >
        −
      </button>
      <span>{props.quantity}</span>
      <button
        type="button"
        aria-label={`${props.name}, тоо нэмэх`}
        onClick={() => props.onChange(props.quantity + 1)}
      >
        +
      </button>
    </div>
  );
}
