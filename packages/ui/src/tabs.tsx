import type { JSX } from "@solidjs/web";
import {
  Tabs as SdkTabs,
  TabsList as SdkTabsList,
  TabsPanel as SdkTabsPanel,
  TabsTab as SdkTabsTab,
} from "@ui-sdk/solid/tabs";

import { cx } from "./cx";

export function Tabs<T extends string = string>(props: {
  value: T;
  onChange: (value: T) => void;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <SdkTabs
      value={props.value}
      onValueChange={(next) => (next === null ? undefined : props.onChange(next))}
      class={props.class}
    >
      {props.children}
    </SdkTabs>
  );
}

export function TabList(props: { label: string; class?: string; children: JSX.Element }) {
  return (
    <SdkTabsList aria-label={props.label} class={cx("seg seg-full lg:w-auto", props.class)}>
      {props.children}
    </SdkTabsList>
  );
}

export function Tab<T extends string = string>(props: {
  value: T;
  disabled?: boolean;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <SdkTabsTab value={props.value} disabled={props.disabled} class={props.class}>
      {props.children}
    </SdkTabsTab>
  );
}

export function TabPanel<T extends string = string>(props: {
  value: T;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <SdkTabsPanel value={props.value} class={props.class}>
      {props.children}
    </SdkTabsPanel>
  );
}
