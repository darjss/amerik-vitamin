import { useLocation } from "@solidjs/router";
import * as Predicate from "effect/Predicate";
import { onSettled } from "solid-js";

const places = new Map<string, number>();

const visit = (address: string) => {
  const state: unknown = window.history.state;

  return `${Predicate.hasProperty(state, "_depth") ? String(state._depth) : ""} ${address}`;
};

export function KeepPlace() {
  const location = useLocation();
  const here = () => visit(location.pathname + location.search);

  onSettled(() => {
    const last = places.get(here());
    const _returned = last === undefined ? undefined : window.scrollTo(0, last);

    const remember = () => {
      places.set(here(), window.scrollY);
    };

    window.addEventListener("scroll", remember, { passive: true });

    return () => window.removeEventListener("scroll", remember);
  });

  return null;
}
