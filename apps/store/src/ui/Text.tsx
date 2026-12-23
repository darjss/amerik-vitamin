import type { JSX } from "@solidjs/web";
import { dynamic } from "@solidjs/web";

const SIZES = {
  display: "text-display",
  title: "text-title",
  section: "text-lg font-black tracking-tight",
  label: "text-md font-bold",
} as const;

type HeadingLevel = "h1" | "h2" | "h3" | "p";

export function Heading(props: {
  as?: HeadingLevel;
  size?: keyof typeof SIZES;
  class?: string;
  anchor?: string;
  children: JSX.Element;
}) {
  const Tag = dynamic(() => props.as ?? "h2");

  return (
    <Tag id={props.anchor} class={[SIZES[props.size ?? "title"], props.class]}>
      {props.children}
    </Tag>
  );
}
