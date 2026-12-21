import { Show } from "solid-js";

export function SeoHead(props: { title: string; description: string; jsonLd?: string }) {
  return (
    <>
      <title>{props.title}</title>
      <link rel="icon" type="image/png" href="/logo.png" />
      <meta name="description" content={props.description} />
      <Show when={props.jsonLd}>
        {(script) => <script type="application/ld+json">{script()}</script>}
      </Show>
    </>
  );
}
