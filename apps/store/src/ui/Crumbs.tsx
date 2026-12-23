import { For, Show } from "solid-js";

export function Crumbs(props: {
  links: ReadonlyArray<{ readonly href: string; readonly label: string }>;
  current?: string;
}) {
  return (
    <nav class="flex flex-wrap gap-x-2 text-sm text-ink-muted" aria-label="Байршил">
      <For each={props.links} keyed={false}>
        {(link, index) => (
          <>
            <Show when={index > 0}>
              <span aria-hidden="true">/</span>
            </Show>
            <a class="underline underline-offset-2" href={link().href}>
              {link().label}
            </a>
          </>
        )}
      </For>
      <Show when={props.current}>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{props.current}</span>
      </Show>
    </nav>
  );
}
