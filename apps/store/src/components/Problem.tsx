import { httpStatus } from "@solidjs/web";
import { createSignal, Errored, Loading, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

import type { StoreFailure } from "../lib/store-failure";
import { Button, ButtonLink, CloseButton, TextLink } from "../ui/Button";
import { Heading } from "../ui/Text";
import { report } from "./Analytics";
import { Art } from "./Art";
import { isOffline, recover } from "./Crash";

const createOffline = () => {
  const [offline, setOffline] = createSignal(isOffline());

  onSettled(() => {
    const follow = () => setOffline(isOffline());

    window.addEventListener("online", follow);
    window.addEventListener("offline", follow);

    return () => {
      window.removeEventListener("online", follow);
      window.removeEventListener("offline", follow);
    };
  });

  return offline;
};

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

const NEXT_STEPS = {
  contact: { hint: "Асуух зүйл байвал бидэнд бичээрэй.", href: "/contact", label: "Бидэнд бичих" },
  shop: { hint: "Бараагаа дахин захиалаарай.", href: "/c/all", label: "Бараа харах" },
};

function DeadLink(props: { failure: StoreFailure }) {
  httpStatus(404);
  onSettled(() => report("page", props.failure.tag));
  const next = () => NEXT_STEPS[props.failure.action.kind === "shop" ? "shop" : "contact"];

  return (
    <ProblemPage title={props.failure.text} message={next().hint}>
      <ButtonLink class="w-full" href={next().href}>
        {next().label}
      </ButtonLink>
    </ProblemPage>
  );
}

export function LinkProblem(props: { failure: StoreFailure }) {
  return (
    <Show
      when={props.failure.action.kind === "retry"}
      fallback={<DeadLink failure={props.failure} />}
    >
      <LoadProblem retry={() => recover(() => undefined)} />
    </Show>
  );
}

export function LoadProblem(props: { message?: string; retry: () => void }) {
  httpStatus(503);
  onSettled(() => report("page", "ServerDown"));
  const offline = createOffline();

  return (
    <ProblemPage
      offline={offline()}
      title={offline() ? "Интернэт алга" : (props.message ?? "Хуудас ачаалсангүй")}
      message={
        offline()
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

function PartProblem(props: { retry: () => void; onClose: () => void }) {
  const offline = createOffline();

  return (
    <div
      role="alert"
      class="fixed inset-x-4 bottom-4 z-50 mx-auto flex max-w-md items-center gap-3 rounded-cloth bg-surface p-4 shadow-lift"
    >
      <p class="flex-1 text-base">
        {offline() ? "Интернэт алга. Холболтоо шалгаарай." : "Нээгдсэнгүй. Хуудсыг шинэчлээрэй."}
      </p>
      <Button tone="butter" onClick={() => recover(props.retry)}>
        {offline() ? "Дахин" : "Шинэчлэх"}
      </Button>
      <CloseButton onClose={() => props.onClose()} />
    </div>
  );
}

export function LazyPart(props: { onClose: () => void; children: JSX.Element }) {
  return (
    <Errored
      fallback={(_error, retry) => <PartProblem retry={retry} onClose={() => props.onClose()} />}
    >
      <Loading fallback={null}>{props.children}</Loading>
    </Errored>
  );
}
