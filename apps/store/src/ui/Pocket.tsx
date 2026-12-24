import type { JSX } from "@solidjs/web";

import { BagFront } from "./Bag";
import { PhotoPatch } from "./Photo";
import styles from "./pocket.module.css";

const CLIMB_GAP_MS = 25;

export function Pocket(props: {
  href: string;
  label: string;
  index: number;
  current: boolean;
  wide?: boolean;
  children: JSX.Element;
}) {
  return (
    <a
      href={props.href}
      class={[styles.pocket, { [styles.wide]: props.wide }]}
      style={{ "--late": `${props.index * CLIMB_GAP_MS}ms` }}
      aria-current={props.current ? "page" : undefined}
    >
      <span class={styles.inside}>{props.children}</span>
      <BagFront>
        <span class={styles.label}>{props.label}</span>
      </BagFront>
    </a>
  );
}

export function PocketPhoto(props: { loaded: boolean; children: JSX.Element }) {
  return (
    <span class={[styles.photo, { [styles.loaded]: props.loaded }]}>
      <PhotoPatch frame="sticker" class="h-full">
        {props.children}
      </PhotoPatch>
    </span>
  );
}
