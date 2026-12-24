import { httpStatus, isServer } from "@solidjs/web";
import { onSettled, untrack } from "solid-js";

import { Button } from "../ui/Button";

export const isOffline = () => !isServer && !navigator.onLine;

const reloadPage = () => window.location.reload();

export const recover = (retryOffline: () => void) => (isOffline() ? retryOffline() : reloadPage());

const wasReloaded = () =>
  performance
    .getEntriesByType("navigation")
    .some((entry) => entry instanceof PerformanceNavigationTiming && entry.type === "reload");

export function Crash(props: { error: unknown; retry: () => void }) {
  httpStatus(500);
  console.error(untrack(() => props.error));
  const offline = isOffline();

  onSettled(() => (offline || wasReloaded() ? undefined : reloadPage()));

  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center text-md" role="alert">
      <h1 class="text-xl font-bold">{offline ? "Интернэт алга" : "Хуудас нээгдсэнгүй"}</h1>
      <p class="mt-2 mb-6 text-ink-muted">
        {offline
          ? "Холболтоо шалгаад дахин оролдоно уу."
          : "Хуудсыг шинэчлээд үзээрэй. Сагс тань хэвээрээ."}
      </p>
      <Button class="w-full" onClick={() => recover(props.retry)}>
        {offline ? "Дахин оролдох" : "Хуудсыг шинэчлэх"}
      </Button>
    </div>
  );
}
