export function Blossom(props: { kind: number; pop?: boolean }) {
  return (
    <i
      aria-hidden="true"
      class={[
        "blossom absolute",
        props.pop ? "inset-0 m-auto size-16 animate-pop" : "-top-2 -left-2 z-2 size-11",
      ]}
      style={{ "--blossom": String(props.kind % 8) }}
    />
  );
}
