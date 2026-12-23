export function Art(props: {
  name: string;
  width: number;
  height: number;
  alt?: string;
  class?: string;
  folder?: "sewn" | "print";
  wide?: string;
  priority?: boolean;
  eager?: boolean;
}) {
  const path = () => `/${props.folder ?? "sewn"}/${props.name}`;

  return (
    <picture>
      {props.wide ? (
        <source media="(min-width: 760px)" type="image/avif" srcset={`/sewn/${props.wide}.avif`} />
      ) : undefined}
      {props.wide ? (
        <source media="(min-width: 760px)" srcset={`/sewn/${props.wide}.webp`} />
      ) : undefined}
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
