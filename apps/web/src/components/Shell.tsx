import type { Role } from "@amerik/contracts";
import { ApiClient, RuntimeContext } from "@amerik/sdk";
import { useLocation } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createContext, createSignal, For, onSettled, Show, useContext } from "solid-js";
import BellIcon from "~icons/ph/bell";
import BellFillIcon from "~icons/ph/bell-fill";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import CheckIcon from "~icons/ph/check-bold";
import ChartLineUpIcon from "~icons/ph/chart-line-up";
import ChartLineUpFillIcon from "~icons/ph/chart-line-up-fill";
import ClipboardListIcon from "~icons/ph/clipboard-text";
import ClipboardListFillIcon from "~icons/ph/clipboard-text-fill";
import FoldersIcon from "~icons/ph/folders";
import FoldersFillIcon from "~icons/ph/folders-fill";
import HouseIcon from "~icons/ph/house";
import HouseFillIcon from "~icons/ph/house-fill";
import ListChecksIcon from "~icons/ph/list-checks";
import ListChecksFillIcon from "~icons/ph/list-checks-fill";
import ListIcon from "~icons/ph/list-bold";
import PackageIcon from "~icons/ph/package";
import PackageFillIcon from "~icons/ph/package-fill";
import PaletteIcon from "~icons/ph/palette";
import PillIcon from "~icons/ph/pill";
import PillFillIcon from "~icons/ph/pill-fill";
import TruckIcon from "~icons/ph/truck";
import TruckFillIcon from "~icons/ph/truck-fill";
import UsersIcon from "~icons/ph/users";
import UsersFillIcon from "~icons/ph/users-fill";
import XIcon from "~icons/ph/x-bold";

import { cx } from "../lib/styles";
import { SCHEMES, useTheme } from "./Theme";
import type { Scheme } from "./Theme";
import { Drawer } from "./Ui";
import type { Icon } from "./Ui";

const NAV_ITEMS: ReadonlyArray<{
  href: string;
  label: string;
  Icon: Icon;
  Active: Icon;
}> = [
  { href: "/", label: "Нүүр", Icon: HouseIcon, Active: HouseFillIcon },
  { href: "/pack", label: "Савлах", Icon: PackageIcon, Active: PackageFillIcon },
  { href: "/orders", label: "Захиалга", Icon: ClipboardListIcon, Active: ClipboardListFillIcon },
  { href: "/products", label: "Бараа", Icon: PillIcon, Active: PillFillIcon },
  { href: "/arrivals", label: "Ачаа", Icon: TruckIcon, Active: TruckFillIcon },
];

const QUICK_ITEMS: ReadonlyArray<{
  href: string;
  label: string;
  Icon: Icon;
  Active: Icon;
  ownerOnly?: boolean;
}> = [
  { href: "/count", label: "Тооллого", Icon: ListChecksIcon, Active: ListChecksFillIcon },
  {
    href: "/cockpit",
    label: "Кокпит",
    Icon: ChartLineUpIcon,
    Active: ChartLineUpFillIcon,
    ownerOnly: true,
  },
  { href: "/customers", label: "Харилцагч", Icon: UsersIcon, Active: UsersFillIcon },
  { href: "/catalog", label: "Брэнд · Ангилал", Icon: FoldersIcon, Active: FoldersFillIcon },
  { href: "/waitlist", label: "Хүлээлэг", Icon: BellIcon, Active: BellFillIcon },
];

const RoleContext = createContext<() => Role>(() => "packer");

const useRole = () => useContext(RoleContext);

export const useIsOwner = () => {
  const role = useRole();

  return () => role() === "owner";
};

const isCurrent = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

export function Brand(props: { small?: boolean }) {
  return (
    <a href="/" class="flex items-center gap-2.5">
      <img
        src="/logo.png"
        alt="Amerik Vitamin"
        width={props.small ? 32 : 34}
        height={props.small ? 32 : 34}
        class={cx("rounded-[var(--radius)] object-cover", props.small ? "size-8" : "size-[34px]")}
      />
      <div class="leading-tight">
        <div class="text-[15px] font-bold tracking-tight text-ink">Amerik Vitamin</div>
        <Show when={!props.small}>
          <div class="text-[12.5px] text-ink-3">Удирдлага</div>
        </Show>
      </div>
    </a>
  );
}

function SchemeDots(props: { s: Scheme }) {
  return (
    <span class="ml-auto flex -space-x-1" aria-hidden="true">
      <i
        class="block size-3.5 rounded-full ring-2 ring-surface"
        style={{
          background: props.s.p.bg,
          "box-shadow": `inset 0 0 0 1px ${props.s.p.line2}`,
        }}
      />
      <i
        class="block size-3.5 rounded-full ring-2 ring-surface"
        style={{ background: props.s.p.primary }}
      />
      <i
        class="block size-3.5 rounded-full ring-2 ring-surface"
        style={{ background: props.s.p.accent }}
      />
    </span>
  );
}

export function StyleButton() {
  const { setPickerOpen } = useTheme();

  return (
    <button
      type="button"
      class="btn btn-ghost btn-icon btn-sm btn-round flex-none"
      aria-label="Өнгө ба загвар"
      onClick={() => setPickerOpen(true)}
    >
      <PaletteIcon class="size-[19px]" />
    </button>
  );
}

const MenuContext = createContext<() => void>(() => {});

function MobileMenuButton() {
  const openMenu = useContext(MenuContext);

  return (
    <button
      type="button"
      class="btn btn-ghost btn-icon btn-sm btn-round flex-none lg:hidden"
      aria-label="Цэс"
      onClick={() => openMenu()}
    >
      <ListIcon class="size-[19px]" />
    </button>
  );
}

function MobileMenuDrawer(props: { open: boolean; onClose: () => void }) {
  const location = useLocation();
  const isOwner = useIsOwner();
  const quickItems = () => QUICK_ITEMS.filter((item) => !item.ownerOnly || isOwner());

  return (
    <Drawer open={props.open} title="Цэс" side="right" onClose={props.onClose}>
      <nav class="card divide overflow-hidden" aria-label="Нэмэлт цэс">
        <For each={quickItems()}>
          {(item) => {
            const active = () => isCurrent(location.pathname, item.href);

            return (
              <a
                href={item.href}
                onClick={() => props.onClose()}
                class="flex items-center gap-3 px-4 py-3 text-[15px] font-medium hover:bg-sunk/60"
                aria-current={active() ? "page" : undefined}
              >
                <Show when={active()} fallback={<item.Icon class="size-[20px] text-ink-2" />}>
                  <item.Active class="size-[20px] text-accent-text" />
                </Show>
                <span>{item.label}</span>
              </a>
            );
          }}
        </For>
      </nav>
    </Drawer>
  );
}

export function Sidebar() {
  const location = useLocation();
  const isOwner = useIsOwner();
  const { scheme, setPickerOpen } = useTheme();
  const activeScheme = () => SCHEMES.find((entry) => entry.id === scheme()) ?? SCHEMES[1];
  const quickItems = () => QUICK_ITEMS.filter((item) => !item.ownerOnly || isOwner());

  return (
    <aside class="side fixed inset-y-0 left-0 z-20 hidden w-[236px] flex-col px-3 py-5 lg:flex">
      <div class="px-2 pb-6">
        <Brand />
      </div>
      <nav class="flex flex-col gap-0.5" aria-label="Үндсэн цэс">
        <For each={NAV_ITEMS}>
          {(item) => {
            const active = () => isCurrent(location.pathname, item.href);

            return (
              <a href={item.href} class="navlink" aria-current={active() ? "page" : undefined}>
                <Show when={active()} fallback={<item.Icon class="size-[18px]" />}>
                  <item.Active class="size-[18px]" />
                </Show>
                {item.label}
              </a>
            );
          }}
        </For>
      </nav>
      <div class="hair-t mt-4 pt-4">
        <div class="flex flex-col gap-0.5">
          <For each={quickItems()}>
            {(item) => {
              const active = () => isCurrent(location.pathname, item.href);

              return (
                <a href={item.href} class="navlink" aria-current={active() ? "page" : undefined}>
                  <Show when={active()} fallback={<item.Icon class="size-[18px]" />}>
                    <item.Active class="size-[18px]" />
                  </Show>
                  {item.label}
                </a>
              );
            }}
          </For>
        </div>
      </div>
      <div class="mt-auto flex flex-col gap-1 px-1 pt-4">
        <button type="button" class="navlink w-full" onClick={() => setPickerOpen(true)}>
          <PaletteIcon class="size-[18px]" />
          <span class="whitespace-nowrap">Өнгө ба загвар</span>
          <SchemeDots s={activeScheme()} />
        </button>
      </div>
    </aside>
  );
}

export function BottomTabBar() {
  const location = useLocation();

  return (
    <nav
      class="tabbar fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 lg:hidden"
      aria-label="Үндсэн цэс"
    >
      <For each={NAV_ITEMS}>
        {(item) => {
          const active = () => isCurrent(location.pathname, item.href);

          return (
            <a href={item.href} aria-current={active() ? "page" : undefined}>
              <span class="tab-ico">
                <Show when={active()} fallback={<item.Icon class="size-[21px]" />}>
                  <item.Active class="size-[21px]" />
                </Show>
              </span>
              {item.label}
            </a>
          );
        }}
      </For>
    </nav>
  );
}

export function AppShell(props: { children: JSX.Element }) {
  const runtime = useContext(RuntimeContext);
  const [role, setRole] = createSignal<Role>("packer");
  const [menuOpen, setMenuOpen] = createSignal(false);

  onSettled(() => {
    const fiber = runtime.runFork(
      ApiClient.use((api) => api.me()).pipe(
        Effect.tap(({ role: nextRole }) => Effect.sync(() => setRole(nextRole))),
        Effect.catchCause(() => Effect.void),
      ),
    );

    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  });

  return (
    <RoleContext value={role}>
      <MenuContext value={() => setMenuOpen(true)}>
        <div class="min-h-dvh">
          <Sidebar />
          <main class="min-w-0 px-3 pt-0 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] lg:ml-[236px] lg:px-8 lg:pt-7 lg:pb-12">
            {props.children}
          </main>
          <BottomTabBar />
          <MobileMenuDrawer open={menuOpen()} onClose={() => setMenuOpen(false)} />
          <StylePicker />
        </div>
      </MenuContext>
    </RoleContext>
  );
}

export function PageHead(props: {
  title: string;
  sub?: JSX.Element;
  action?: JSX.Element;
  brand?: boolean;
  children?: JSX.Element;
}) {
  return (
    <header class="appbar sticky top-0 z-30 -mx-3 mb-3 px-4 pt-[calc(env(safe-area-inset-top)+10px)] pb-2 lg:static lg:mx-0 lg:mb-5 lg:bg-transparent lg:px-0 lg:pt-0 lg:pb-0 lg:backdrop-blur-none">
      <div class="flex min-h-11 items-center gap-2 lg:gap-3">
        <div class="min-w-0 flex-1">
          <Show
            when={props.brand}
            fallback={
              <h1 class="display truncate text-[20px] font-semibold tracking-tight lg:text-[24px]">
                {props.title}
              </h1>
            }
          >
            <div class="lg:hidden">
              <h1 class="sr-only">{props.title}</h1>
              <Brand small />
            </div>
            <h1 class="display hidden text-[24px] font-semibold tracking-tight lg:block">
              {props.title}
            </h1>
          </Show>
          <Show when={props.sub}>
            <div class="mt-0.5 truncate text-[13px] text-ink-2 lg:text-[14px]">{props.sub}</div>
          </Show>
        </div>
        {props.action}
        <StyleButton />
        <MobileMenuButton />
      </div>
      {props.children}
    </header>
  );
}

function StylePicker() {
  const { density, pickerOpen, setDensity, setPickerOpen } = useTheme();

  return (
    <Drawer
      open={pickerOpen()}
      title="Өнгө ба загвар"
      side="right"
      onClose={() => setPickerOpen(false)}
      class="bg-bg p-0"
    >
      <header class="flex items-center gap-2 px-4 pt-3 pb-2">
        <div class="min-w-0 flex-1">
          <h2 class="text-[19px] font-bold tracking-tight">Өнгө ба загвар</h2>
          <p class="text-[13px] text-ink-2">Шууд солигдоно · энэ төхөөрөмжид хадгална</p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-icon btn-sm btn-round"
          aria-label="Хаах"
          onClick={() => setPickerOpen(false)}
        >
          <XIcon class="size-[19px]" />
        </button>
      </header>
      <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
        <div class="grid gap-2.5" role="radiogroup" aria-label="Өнгөний схем">
          <For each={SCHEMES}>{(entry) => <SchemeCard s={entry} />}</For>
        </div>
        <div class="mt-5">
          <p class="label mb-2">Нягтрал</p>
          <div class="seg seg-full" role="tablist" aria-label="Нягтрал">
            <button
              type="button"
              role="tab"
              aria-selected={density() === "comfy" ? "true" : "false"}
              onClick={() => setDensity("comfy")}
            >
              Тав тухтай
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={density() === "compact" ? "true" : "false"}
              onClick={() => setDensity("compact")}
            >
              Нягт
            </button>
          </div>
        </div>
      </div>
    </Drawer>
  );
}

function SchemeCard(props: { s: Scheme }) {
  const { scheme, setScheme } = useTheme();
  const palette = () => props.s.p;
  const active = () => scheme() === props.s.id;

  return (
    <button
      type="button"
      role="radio"
      aria-checked={active() ? "true" : "false"}
      data-scheme-id={props.s.id}
      class="swatch"
      onClick={() => setScheme(props.s.id)}
    >
      <div class="flex items-center gap-3 px-3 py-3" style={{ background: palette().bg }}>
        <div
          class="min-w-0 flex-1 px-3 py-2.5"
          style={{
            background: palette().surface,
            "border-radius": palette().radiusLg,
            border: `1px solid ${palette().line}`,
          }}
        >
          <div class="flex items-center gap-2">
            <span class="num text-[15px] font-bold" style={{ color: palette().ink }}>
              3.7 сая₮
            </span>
            <span class="text-[11.5px] font-semibold" style={{ color: palette().ok }}>
              ↗ 12%
            </span>
          </div>
          <div class="mt-1.5 flex items-end gap-[3px]" style={{ height: "20px" }}>
            <For each={[9, 13, 8, 15, 11, 17, 12, 19, 14, 20]}>
              {(height, index) => (
                <i
                  class="block w-full"
                  style={{
                    height: `${height}px`,
                    background: index() === 9 ? palette().accent : palette().chart,
                    "border-radius": props.s.id === "swiss" ? "0" : "2px",
                  }}
                />
              )}
            </For>
          </div>
        </div>
        <div class="flex flex-none flex-col items-end gap-1.5">
          <span
            class="px-2.5 py-1 text-[12px] font-semibold"
            style={{
              background: palette().primary,
              color: palette().onPrimary,
              "border-radius": palette().radius,
            }}
          >
            Савлах →
          </span>
          <span class="flex items-center gap-1.5">
            <span
              class="py-px pr-1.5 pl-2 text-[11px] font-semibold"
              style={{
                background: palette().hiSoft,
                color: palette().hiText,
                "border-left": `2px solid ${palette().hi}`,
              }}
            >
              Тэмдэглэл
            </span>
          </span>
        </div>
      </div>
      <div class="flex items-center gap-2 px-3 py-2.5">
        <span class="num text-[13px] font-bold text-ink-3">{props.s.n}</span>
        <div class="min-w-0 flex-1">
          <div class="text-[15px] font-bold leading-tight">{props.s.name}</div>
          <div class="truncate text-[12.5px] text-ink-3">{props.s.note}</div>
        </div>
        <Show when={active()}>
          <span class="grid size-6 place-items-center rounded-full bg-ink text-surface">
            <CheckIcon class="size-3.5" />
          </span>
        </Show>
      </div>
    </button>
  );
}
