const PLACES = {
  corner: "absolute -top-2 -left-2 z-2 size-11",
  middle: "absolute inset-0 m-auto size-16",
  inline: "size-10 flex-none",
} as const;

export function Blossom(props: {
  kind: number;
  place?: keyof typeof PLACES;
  motion?: "still" | "pop";
}) {
  return (
    <i
      aria-hidden="true"
      class={[
        "blossom",
        PLACES[props.place ?? "corner"],
        props.motion === "pop" ? "animate-pop" : "",
      ]}
      style={{ "--blossom": String(props.kind % 8) }}
    />
  );
}
