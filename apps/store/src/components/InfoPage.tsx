import type { StoreConfigView } from "@amerik/contracts";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Loading } from "solid-js";

import { getStoreConfigAction } from "../frames/store-actions";
import { FACEBOOK_PAGE_URL, HIDDEN_INFO_PATHS, SITE_NAME, SUPPORT_EMAIL } from "../lib/seo";
import { ButtonLink, TextLink } from "../ui/Button";
import { SewingLoader } from "../ui/Loader";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";
import { LazyCartDrawer } from "./CatalogFrameView";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { SeoHead } from "./SeoHead";

export function InfoPage(props: {
  title: string;
  lead: string;
  seoDescription: (config: StoreConfigView) => string;
  canonical: string;
  jsonLd?: (config: StoreConfigView) => string;
  children: (config: StoreConfigView) => JSX.Element;
}) {
  const info = createMemo(() => getStoreConfigAction());

  return (
    <Loading fallback={<SewingLoader />}>
      <div class="flex min-h-dvh flex-col">
        <SeoHead
          title={`${props.title} | ${SITE_NAME}`}
          description={props.seoDescription(info().config)}
          noindex={HIDDEN_INFO_PATHS.has(props.canonical)}
          canonical={props.canonical}
          jsonLd={props.jsonLd?.(info().config)}
        />
        <Header />
        <main class="mx-auto w-full max-w-2xl flex-1 px-4 pt-5 pb-12">
          <header class="mb-7">
            <TextLink href="/">← Дэлгүүр рүү буцах</TextLink>
            <Heading as="h1" class="mt-3">
              {props.title}
            </Heading>
            <p class="mt-2 text-base text-ink-muted">{props.lead}</p>
          </header>
          {props.children(info().config)}
        </main>
        <Footer config={info().config} />
        <LazyCartDrawer config={info().config} />
      </div>
    </Loading>
  );
}

function PolicyPatch(props: { heading: string; body: string; children?: JSX.Element }) {
  return (
    <Patch>
      <Heading size="label">{props.heading}</Heading>
      <p class="mt-2 text-base leading-relaxed text-ink-muted">{props.body}</p>
      {props.children}
    </Patch>
  );
}

type PolicySection = { readonly heading: string; readonly body: string };

export function Policy(props: { sections: ReadonlyArray<PolicySection>; contact: PolicySection }) {
  return (
    <div class="space-y-4">
      <For each={props.sections} keyed={(section) => section.heading}>
        {(section) => <PolicyPatch heading={section().heading} body={section().body} />}
      </For>
      <PolicyPatch heading={props.contact.heading} body={props.contact.body}>
        <div class="mt-4 flex flex-wrap gap-2">
          <ButtonLink tone="ink" href={`mailto:${SUPPORT_EMAIL}`}>
            {SUPPORT_EMAIL}
          </ButtonLink>
          <ButtonLink tone="ink" href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
            Facebook хуудас
          </ButtonLink>
        </div>
      </PolicyPatch>
    </div>
  );
}
