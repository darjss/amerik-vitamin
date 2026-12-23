import type { JSX } from "@solidjs/web";
import { For } from "solid-js";

import { Art } from "../components/Art";
import { Blossom } from "./Blossom";
import { scrap } from "./Form";

function SewnSwatch(props: { index: number; class?: string }) {
  return (
    <div
      class={["swatch weave relative rounded-cloth", scrap(props.index), props.class]}
      style={{ "--late": `${(props.index % 4) * 180}ms` }}
    >
      <svg class="absolute inset-0 size-full" aria-hidden="true">
        <rect class="swatch-hole" pathLength="100" />
        <rect class="swatch-thread" pathLength="100" />
      </svg>
      <i class="swatch-needle" aria-hidden="true" />
      <Blossom kind={props.index * 3 + 2} place="middle" motion="pop" />
    </div>
  );
}

function Loader(props: { class?: string; children: JSX.Element }) {
  return (
    <div role="status" class={["mx-auto min-h-[80svh] w-full max-w-shell px-4 py-6", props.class]}>
      <span class="sr-only">Ачаалж байна</span>
      {props.children}
    </div>
  );
}

function Basting(props: { class: string }) {
  return <div class={["basting h-5", props.class]} />;
}

export function ShelfLoader() {
  return (
    <Loader>
      <Basting class="w-56" />
      <div class="mt-8 grid grid-cols-2 gap-x-3.5 gap-y-6.5 md:grid-cols-4 md:gap-x-6">
        <For each={[0, 1, 2, 3, 4, 5, 6, 7]} keyed={false}>
          {(index) => (
            <div>
              <SewnSwatch index={index()} class="aspect-square" />
              <Basting class="mt-4 w-4/5" />
              <Basting class="mt-2 w-2/5" />
            </div>
          )}
        </For>
      </div>
    </Loader>
  );
}

export function ProductLoader() {
  return (
    <Loader>
      <div class="grid gap-7 lg:grid-cols-[minmax(0,1fr)_460px] lg:gap-12">
        <SewnSwatch index={1} class="aspect-square" />
        <div class="space-y-5">
          <Basting class="w-1/3" />
          <Basting class="w-4/5" />
          <Basting class="w-1/2" />
          <div class="grid grid-cols-2 gap-2.5">
            <SewnSwatch index={0} class="h-20" />
            <SewnSwatch index={2} class="h-20" />
          </div>
        </div>
      </div>
    </Loader>
  );
}

export function SewingLoader() {
  return (
    <Loader class="flex flex-col items-center justify-center gap-6">
      <Art name="s4" width={230} height={220} class="w-44 animate-nod" eager />
      <Basting class="w-56" />
    </Loader>
  );
}
