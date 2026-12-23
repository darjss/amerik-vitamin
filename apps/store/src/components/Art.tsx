export function Art(props: {
  name: string;
  width: number;
  height: number;
  alt?: string;
  class?: string;
  folder?: "sewn" | "print";
  priority?: boolean;
  eager?: boolean;
}) {
  const path = () => `/${props.folder ?? "sewn"}/${props.name}`;

  return (
    <picture>
      <source type="image/avif" srcset={`${path()}.avif`} />
      <img
        src={`${path()}.webp`}
        alt={props.alt ?? ""}
        width={props.width}
        height={props.height}
        class={props.class}
        loading={props.priority || props.eager ? "eager" : "lazy"}
        fetchpriority={props.priority ? "high" : undefined}
        decoding="async"
      />
    </picture>
  );
}
