import { httpStatus, isServer } from "@solidjs/web";
import { onSettled, untrack } from "solid-js";

import { report } from "./Analytics";

export const isOffline = () => !isServer && !navigator.onLine;

const reloadPage = () => window.location.reload();

export const recover = (retryOffline: () => void) => (isOffline() ? retryOffline() : reloadPage());

const RELOADED_KEY = "crash-reloaded";

const claimReload = () => {
  const buildAndPage = `${import.meta.url} ${window.location.pathname}`;

  try {
    const claimed = sessionStorage.getItem(RELOADED_KEY) !== buildAndPage;
    sessionStorage.setItem(RELOADED_KEY, buildAndPage);

    return claimed;
  } catch (error) {
    console.warn("Session storage is blocked", error);

    return false;
  }
};

export function Crash(props: { error: unknown; retry: () => void }) {
  httpStatus(500);
  console.error(untrack(() => props.error));
  const offline = isOffline();

  onSettled(() => (!offline && claimReload() ? reloadPage() : report("page", "Crash")));

  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center text-md" role="alert">
      <h1 class="text-xl font-bold">{offline ? "Интернэт алга" : "Хуудас нээгдсэнгүй"}</h1>
      <p class="mt-2 mb-6 text-ink-muted">
        {offline
          ? "Холболтоо шалгаад дахин оролдоно уу."
          : "Хуудсыг шинэчлээд үзээрэй. Сагс тань хэвээрээ."}
      </p>
      <button
        type="button"
        class="min-h-14 w-full rounded-cloth bg-orange px-5 text-md font-bold shadow-press"
        onClick={() => recover(props.retry)}
      >
        {offline ? "Дахин оролдох" : "Хуудсыг шинэчлэх"}
      </button>
    </div>
  );
}
