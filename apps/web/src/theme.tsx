import * as Result from "effect/Result";
import { createContext, createSignal, onSettled, useContext } from "solid-js";
import type { JSX } from "@solidjs/web";

export type SchemeId = "stone" | "cream" | "cobalt" | "pine" | "swiss";

export type Density = "comfy" | "compact";

export type Palette = {
  readonly bg: string;
  readonly surface: string;
  readonly sunk: string;
  readonly ink: string;
  readonly ink2: string;
  readonly ink3: string;
  readonly line: string;
  readonly line2: string;
  readonly primary: string;
  readonly onPrimary: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly accentSoft: string;
  readonly accentText: string;
  readonly hi: string;
  readonly hiSoft: string;
  readonly hiText: string;
  readonly ok: string;
  readonly okSoft: string;
  readonly warn: string;
  readonly warnSoft: string;
  readonly bad: string;
  readonly badSoft: string;
  readonly chart: string;
  readonly radius: string;
  readonly radiusLg: string;
};

export type Scheme = {
  readonly id: SchemeId;
  readonly n: number;
  readonly name: string;
  readonly note: string;
  readonly p: Palette;
};

export const SCHEMES: ReadonlyArray<Scheme> = [
  {
    id: "stone",
    n: 1,
    name: "Дулаан чулуу",
    note: "Алебастр · эспрессо · терракота",
    p: {
      bg: "#F4F1EA",
      surface: "#FFFFFF",
      sunk: "#ECE7DD",
      ink: "#1F1C18",
      ink2: "#5A5349",
      ink3: "#746C60",
      line: "#E8E2D7",
      line2: "#D7CFC1",
      primary: "#1F1C18",
      onPrimary: "#FBF8F2",
      accent: "#BF5630",
      onAccent: "#FFFFFF",
      accentSoft: "#F6E8DF",
      accentText: "#A8471F",
      hi: "#BF5630",
      hiSoft: "#FAEFE8",
      hiText: "#7E3518",
      ok: "#3E7558",
      okSoft: "#E8F0EA",
      warn: "#94600F",
      warnSoft: "#F6EEDD",
      bad: "#A63B2C",
      badSoft: "#F8E8E4",
      chart: "#DDD5C7",
      radius: "8px",
      radiusLg: "14px",
    },
  },
  {
    id: "cream",
    n: 2,
    name: "Нарлаг цөцгий",
    note: "Зааны яс · нүүрс · цөцгийн алт",
    p: {
      bg: "#FAF7EE",
      surface: "#FFFFFF",
      sunk: "#F1ECDD",
      ink: "#23201A",
      ink2: "#5B554A",
      ink3: "#756E60",
      line: "#EEE8D9",
      line2: "#DDD5C1",
      primary: "#23201A",
      onPrimary: "#FFF8E1",
      accent: "#E4B624",
      onAccent: "#23201A",
      accentSoft: "#FBF2CF",
      accentText: "#7F6200",
      hi: "#E4B624",
      hiSoft: "#FCF5DA",
      hiText: "#5E4800",
      ok: "#487252",
      okSoft: "#EAF1E8",
      warn: "#8F5E10",
      warnSoft: "#FAF0D8",
      bad: "#A53D2D",
      badSoft: "#F9E9E4",
      chart: "#E9E2CF",
      radius: "10px",
      radiusLg: "16px",
    },
  },
  {
    id: "cobalt",
    n: 3,
    name: "Цасан цэнхэр",
    note: "Манан · бэх · кобальт",
    p: {
      bg: "#F3F5F9",
      surface: "#FFFFFF",
      sunk: "#E8ECF3",
      ink: "#141926",
      ink2: "#4A5366",
      ink3: "#646D80",
      line: "#E4E8F0",
      line2: "#D0D6E2",
      primary: "#2354D1",
      onPrimary: "#FFFFFF",
      accent: "#2354D1",
      onAccent: "#FFFFFF",
      accentSoft: "#E8EEFC",
      accentText: "#2354D1",
      hi: "#2354D1",
      hiSoft: "#EEF2FD",
      hiText: "#1B3F9E",
      ok: "#2A7463",
      okSoft: "#E4F1EE",
      warn: "#935A12",
      warnSoft: "#F7EFE1",
      bad: "#B03A3A",
      badSoft: "#FAE9E9",
      chart: "#D6DDEA",
      radius: "10px",
      radiusLg: "16px",
    },
  },
  {
    id: "pine",
    n: 4,
    name: "Ойн ногоон",
    note: "Маалинга · нарс · хүрэн шар",
    p: {
      bg: "#F3F4EF",
      surface: "#FFFFFF",
      sunk: "#E7E9E1",
      ink: "#18211C",
      ink2: "#4D564F",
      ink3: "#687069",
      line: "#E3E6DD",
      line2: "#CFD4C8",
      primary: "#1C3D2F",
      onPrimary: "#F3F4EF",
      accent: "#1C3D2F",
      onAccent: "#FFFFFF",
      accentSoft: "#E3EBE5",
      accentText: "#1C3D2F",
      hi: "#B88035",
      hiSoft: "#F8F0E3",
      hiText: "#6E4A16",
      ok: "#4B735E",
      okSoft: "#E8EFEA",
      warn: "#8E6119",
      warnSoft: "#F6EEDF",
      bad: "#A3402E",
      badSoft: "#F7E8E3",
      chart: "#D8DDD2",
      radius: "7px",
      radiusLg: "12px",
    },
  },
  {
    id: "swiss",
    n: 5,
    name: "Төмөр ба улаан",
    note: "Шохой · нүүрс · вермильон",
    p: {
      bg: "#ECECE7",
      surface: "#FFFFFF",
      sunk: "#E2E2DC",
      ink: "#171715",
      ink2: "#4E4E49",
      ink3: "#686862",
      line: "#DFDFD9",
      line2: "#C6C6BF",
      primary: "#171715",
      onPrimary: "#FFFFFF",
      accent: "#D14320",
      onAccent: "#FFFFFF",
      accentSoft: "#FBE9E3",
      accentText: "#B5391A",
      hi: "#D14320",
      hiSoft: "#FCEFEA",
      hiText: "#8C2B12",
      ok: "#3F6B4F",
      okSoft: "#E7EEE9",
      warn: "#87631A",
      warnSoft: "#F3EEDF",
      bad: "#A02F1C",
      badSoft: "#F7E7E3",
      chart: "#D4D4CD",
      radius: "3px",
      radiusLg: "3px",
    },
  },
];

const THEME_STORAGE_KEY = "amerik-theme-scheme";

const DEFAULT_SCHEME: SchemeId = "cream";

const kebab = (key: string) => key.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`);

const schemeCss = () =>
  SCHEMES.map((entry) => {
    const vars = Object.entries(entry.p)
      .map(([key, value]) => `--${kebab(key)}:${value};`)
      .join("");

    return `:root[data-scheme="${entry.id}"]{${vars}}`;
  }).join("\n");

const isSchemeId = (value: string | null): value is SchemeId =>
  value !== null && SCHEMES.some((entry) => entry.id === value);

const readStoredScheme = (): SchemeId => {
  const attempt = Result.try(() =>
    typeof window === "undefined" ? null : window.localStorage.getItem(THEME_STORAGE_KEY),
  );

  const raw = Result.isSuccess(attempt) ? attempt.success : null;

  return isSchemeId(raw) ? raw : DEFAULT_SCHEME;
};

const applyTheme = (nextScheme: SchemeId, nextDensity: Density) => {
  const root = document.documentElement;
  root.dataset.scheme = nextScheme;
  root.dataset.density = nextDensity;

  const found = SCHEMES.find((entry) => entry.id === nextScheme) ?? SCHEMES[1];
  const meta = document.querySelector('meta[name="theme-color"]');

  const _meta = meta !== null ? meta.setAttribute("content", found.p.bg) : undefined;

  const _saved = Result.try(() => window.localStorage.setItem(THEME_STORAGE_KEY, nextScheme));
};

const createThemeState = () => {
  const [scheme, setSchemeSignal] = createSignal<SchemeId>(DEFAULT_SCHEME);
  const [density, setDensitySignal] = createSignal<Density>("comfy");
  const [pickerOpen, setPickerOpen] = createSignal(false);

  const setScheme = (id: SchemeId) => {
    setSchemeSignal(id);
    applyTheme(id, density());
  };

  const setDensity = (next: Density) => {
    setDensitySignal(next);
    applyTheme(scheme(), next);
  };

  onSettled(() => {
    const initial = readStoredScheme();
    setSchemeSignal(initial);

    const existing = document.getElementById("amerik-schemes");

    const _injected =
      existing === null
        ? (() => {
            const style = document.createElement("style");
            style.id = "amerik-schemes";
            style.textContent = schemeCss();
            document.head.appendChild(style);
          })()
        : undefined;

    applyTheme(initial, density());
  });

  return { scheme, density, pickerOpen, setPickerOpen, setScheme, setDensity };
};

export const ThemeContext = createContext<ReturnType<typeof createThemeState>>();

export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider(props: { children: JSX.Element }) {
  return <ThemeContext value={createThemeState()}>{props.children}</ThemeContext>;
}
