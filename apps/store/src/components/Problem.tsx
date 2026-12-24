import { httpStatus, isServer } from "@solidjs/web";
import { Errored, Loading, onSettled, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";

import { Button, ButtonLink, CloseButton, TextLink } from "../ui/Button";
import { Heading } from "../ui/Text";
import { Art } from "./Art";

const isOffline = () => !isServer && !navigator.onLine;

const reloadPage = () => window.location.reload();

export const recover = (retryOffline: () => void) => (isOffline() ? retryOffline() : reloadPage());

const wasReloaded = () =>
  performance
    .getEntriesByType("navigation")
    .some((entry) => entry instanceof PerformanceNavigationTiming && entry.type === "reload");

function ProblemPage(props: {
  title: string;
  message: string;
  offline?: boolean;
  children: JSX.Element;
}) {
  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center" role="alert">
      <Show when={!props.offline}>
        <Art name="s4" width={230} height={220} class="mx-auto mb-5 w-40" />
      </Show>
      <Heading as="h1">{props.title}</Heading>
      <p class="mt-2 mb-6 text-md text-ink-muted">{props.message}</p>
      {props.children}
    </div>
  );
}

export function Problem(props: { message?: string }) {
  return (
    <ProblemPage
      title="Алдаа гарлаа"
      message={props.message ?? "Хуудсыг ачаалж чадсангүй. Дахин оролдоно уу."}
    >
      <ButtonLink tone="ink" href="/">
        Нүүр хуудас руу буцах
      </ButtonLink>
    </ProblemPage>
  );
}

export function LoadProblem(props: { message?: string; retry: () => void }) {
  httpStatus(503);
  const offline = isOffline();

  return (
    <ProblemPage
      offline={offline}
      title={offline ? "Интернэт алга" : (props.message ?? "Хуудас ачаалсангүй")}
      message={
        offline
          ? "Холболтоо шалгаад дахин оролдоно уу."
          : "Манай талд саатал гарлаа. Түр хүлээгээд дахин оролдоно уу."
      }
    >
      <Button class="w-full" onClick={() => props.retry()}>
        Дахин оролдох
      </Button>
      <TextLink class="mt-5 inline-block" href="/">
        Нүүр хуудас
      </TextLink>
    </ProblemPage>
  );
}

export function CrashProblem(props: { error: unknown; retry: () => void }) {
  httpStatus(500);
  console.error(untrack(() => props.error));
  const offline = isOffline();

  onSettled(() => (offline || wasReloaded() ? undefined : reloadPage()));

  return (
    <ProblemPage
      offline={offline}
      title={offline ? "Интернэт алга" : "Хуудас нээгдсэнгүй"}
      message={
        offline
          ? "Холболтоо шалгаад дахин оролдоно уу."
          : "Хуудсыг шинэчлээд үзээрэй. Сагс тань хэвээрээ."
      }
    >
      <Button class="w-full" onClick={() => recover(props.retry)}>
        {offline ? "Дахин оролдох" : "Хуудсыг шинэчлэх"}
      </Button>
    </ProblemPage>
  );
}

export function LazyPart(props: { onClose: () => void; children: JSX.Element }) {
  return (
    <Errored
      fallback={(_error, retry) => (
        <div
          role="alert"
          class="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-cloth bg-surface p-4 shadow-lift"
        >
          <p class="flex-1 text-base">
            <Show when={isOffline()} fallback="Нээгдсэнгүй. Хуудсыг шинэчлээрэй.">
              Интернэт алга. Холболтоо шалгаарай.
            </Show>
          </p>
          <Button tone="butter" onClick={() => recover(retry)}>
            <Show when={isOffline()} fallback="Шинэчлэх">
              Дахин
            </Show>
          </Button>
          <CloseButton onClose={() => props.onClose()} />
        </div>
      )}
    >
      <Loading fallback={null}>{props.children}</Loading>
    </Errored>
  );
}
