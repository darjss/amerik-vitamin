import type { Role } from "@amerik/contracts";
import { Button } from "@amerik/ui";
import { ApiClient, createWrite } from "@amerik/sdk";
import { useLocation, usePreloadRoute } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createContext, createSignal, For, onSettled, Show, useContext } from "solid-js";
import BellIcon from "~icons/ph/bell";
import BellFillIcon from "~icons/ph/bell-fill";
import ChartLineUpIcon from "~icons/ph/chart-line-up";
import ChartLineUpFillIcon from "~icons/ph/chart-line-up-fill";
import ClipboardListIcon from "~icons/ph/clipboard-text";
import FoldersIcon from "~icons/ph/folders";
import FoldersFillIcon from "~icons/ph/folders-fill";
import HouseIcon from "~icons/ph/house";
import ListChecksIcon from "~icons/ph/list-checks";
import ListChecksFillIcon from "~icons/ph/list-checks-fill";
import ListIcon from "~icons/ph/list-bold";
import PackageIcon from "~icons/ph/package";
import PillIcon from "~icons/ph/pill";
import TruckIcon from "~icons/ph/truck";
import UsersIcon from "~icons/ph/users";
import UsersFillIcon from "~icons/ph/users-fill";

import { Reads } from "../lib/reads";
import { cx } from "../lib/styles";
import logoPatch from "../assets/sewn/patch-small.avif";
import { Art, Drawer } from "./Ui";
import type { ArtName, Icon } from "./Ui";

const NAV_ITEMS: ReadonlyArray<{
  href: string;
  label: string;
  Icon: Icon;
  art: ArtName;
}> = [
  { href: "/", label: "Нүүр", Icon: HouseIcon, art: "sun" },
  { href: "/pack", label: "Савлах", Icon: PackageIcon, art: "box" },
  { href: "/orders", label: "Захиалга", Icon: ClipboardListIcon, art: "tote" },
  { href: "/products", label: "Бараа", Icon: PillIcon, art: "orange" },
  { href: "/arrivals", label: "Ачаа", Icon: TruckIcon, art: "plane" },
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

const PRELOADED_TABS = ["/pack", "/orders", "/products", "/"];

const PRELOAD_AFTER_MS = 1500;

const PRELOAD_GAP_MS = 500;

const isCurrent = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname.startsWith(href);

export function Brand(props: { small?: boolean }) {
  return (
    <a href="/" class="block flex-none text-center">
      <img
        src={logoPatch}
        alt="Amerik Vitamin"
        width={312}
        height={177}
        class={cx("h-auto", props.small ? "w-[78px]" : "mx-auto w-36")}
      />
      <Show when={!props.small}>
        <span class="mt-1 block text-[14px] font-semibold text-ink-2">Удирдлага</span>
      </Show>
    </a>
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
                <span class="nav-icon">
                  <Show when={active()} fallback={<item.Icon class="size-[21px]" />}>
                    <Art name={item.art} />
                  </Show>
                </span>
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
                  <span class="nav-icon">
                    <Show when={active()} fallback={<item.Icon class="size-[21px]" />}>
                      <item.Active class="size-[21px]" />
                    </Show>
                  </span>
                  {item.label}
                </a>
              );
            }}
          </For>
        </div>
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
                <Show when={active()} fallback={<item.Icon class="size-[22px]" />}>
                  <Art name={item.art} />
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
  const [role, setRole] = createSignal<Role>("packer");
  const [menuOpen, setMenuOpen] = createSignal(false);
  const { write, busy, failed } = createWrite();

  const loadRole = () =>
    void write(
      ApiClient.use((api) => api.me()),
      ({ role: nextRole }) => setRole(nextRole),
    );

  onSettled(loadRole);

  const reads = useContext(Reads);
  const location = useLocation();
  const preload = usePreloadRoute();

  onSettled(() => {
    const timers = PRELOADED_TABS.map((href, position) =>
      setTimeout(
        () =>
          isCurrent(location.pathname, href) ? undefined : preload(href, { preloadData: true }),
        PRELOAD_AFTER_MS + position * PRELOAD_GAP_MS,
      ),
    );

    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  });

  return (
    <RoleContext value={role}>
      <MenuContext value={() => setMenuOpen(true)}>
        <div class="min-h-dvh">
          <Sidebar />
          <main class="min-w-0 px-3 pt-0 pb-[calc(env(safe-area-inset-bottom)+5.75rem)] lg:ml-[236px] lg:px-8 lg:pt-7 lg:pb-12">
            <Show when={failed()?.action === "retry"}>
              <div role="alert" class="note my-3 items-center">
                <span class="min-w-0 flex-1">
                  Таны эрхийг шалгаж чадсангүй. Зарим цэс харагдахгүй байж болно.
                </span>
                <Button disabled={busy()} onClick={loadRole}>
                  Дахин шалгах
                </Button>
              </div>
            </Show>
            <Show when={reads.unreachable()}>
              <div role="alert" class="note my-3 items-center">
                <span class="min-w-0 flex-1">
                  Шинэчилж чадсангүй. Энэ хуучин мэдээлэл байж болно.
                </span>
                <Button onClick={() => reads.reload()}>Шинэчлэх</Button>
              </div>
            </Show>
            {props.children}
          </main>
          <BottomTabBar />
          <MobileMenuDrawer open={menuOpen()} onClose={() => setMenuOpen(false)} />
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
  art?: ArtName;
  children?: JSX.Element;
}) {
  return (
    <header class="appbar sticky top-0 z-30 -mx-3 mb-3 px-4 pt-[calc(env(safe-area-inset-top)+8px)] pb-2 lg:relative lg:mx-0 lg:mb-5 lg:px-0 lg:pt-0 lg:pb-3">
      <div class="flex min-h-11 items-center gap-2 lg:gap-3">
        <Show when={props.brand}>
          <div class="lg:hidden">
            <Brand small />
          </div>
        </Show>
        <div class="min-w-0 flex-1">
          <div class={cx("flex items-center gap-2 lg:gap-3", props.brand && "max-lg:sr-only")}>
            <Show when={props.art}>{(art) => <Art name={art()} />}</Show>
            <h1 class="display truncate text-[24px] leading-tight lg:text-[32px]">{props.title}</h1>
          </div>
          <Show when={props.sub}>
            {(sub) => (
              <div class="truncate text-[13px] font-medium text-ink-2 lg:text-[14px]">{sub()}</div>
            )}
          </Show>
        </div>
        {props.action}
        <MobileMenuButton />
      </div>
      {props.children}
    </header>
  );
}
