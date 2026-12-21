import { IMAGE_HOST } from "@amerik/sdk/format";
import { Show } from "solid-js";

export function SeoHead(props: { title: string; description: string; jsonLd?: string }) {
  return (
    <>
      <title>{props.title}</title>
      <link rel="icon" type="image/png" href="/logo.png" />
      <link rel="preconnect" href={`https://${IMAGE_HOST}`} crossorigin="" />
      <meta name="description" content={props.description} />
      <Show when={props.jsonLd}>
        {(script) => <script type="application/ld+json">{script()}</script>}
      </Show>
    </>
  );
}
