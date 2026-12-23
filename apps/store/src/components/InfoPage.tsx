import type { StoreConfigView } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { createMemo, Loading, Show } from "solid-js";

import { fetchPublicStoreInfo } from "../frames/info-config";
import { TextLink } from "../ui/Button";
import { SewingLoader } from "../ui/Loader";
import { Heading } from "../ui/Text";
import { LazyCartDrawer } from "./CatalogFrameView";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { SeoHead } from "./SeoHead";

export function InfoPage(props: {
  title: string;
  lead?: string;
  seoTitle: string;
  seoDescription: (config: StoreConfigView) => string;
  noindex?: boolean;
  canonical: string;
  jsonLd?: (config: StoreConfigView) => string;
  children: (config: StoreConfigView) => JSX.Element;
}) {
  const info = createMemo(() => fetchPublicStoreInfo());

  return (
    <Loading fallback={<SewingLoader />}>
      <div class="flex min-h-dvh flex-col">
        <SeoHead
          title={props.seoTitle}
          description={props.seoDescription(info().storeConfig)}
          noindex={props.noindex}
          canonical={props.canonical}
          jsonLd={props.jsonLd?.(info().storeConfig)}
        />
        <Header />
        <main class="mx-auto w-full max-w-2xl flex-1 px-4 pt-5 pb-12">
          <header class="mb-7">
            <TextLink href="/">← Дэлгүүр рүү буцах</TextLink>
            <Heading as="h1" class="mt-3">
              {props.title}
            </Heading>
            <Show when={props.lead}>
              <p class="mt-2 text-base text-ink-muted">{props.lead}</p>
            </Show>
          </header>
          {props.children(info().storeConfig)}
        </main>
        <Footer config={info().storeConfig} />
        <LazyCartDrawer config={info().storeConfig} />
      </div>
    </Loading>
  );
}
