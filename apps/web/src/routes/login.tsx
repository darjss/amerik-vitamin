import { createAuthClient } from "better-auth/client";
import { useSearchParams } from "@solidjs/router";
import { createSignal, onSettled, Show, useContext } from "solid-js";

import { Reads } from "../lib/reads";

const authClient = createAuthClient();

const LOCAL_PATH = /^\/(?![/\\])/u;

export default function Login() {
  const { forget } = useContext(Reads);
  onSettled(forget);

  const [failure, setFailure] = createSignal(false);
  const [params] = useSearchParams<{ next?: string }>();
  const next = () => (LOCAL_PATH.test(params.next ?? "") ? params.next : "/");

  const signIn = async () => {
    setFailure(false);

    const { error } = await authClient.signIn
      .social({ provider: "google", callbackURL: next() })
      .catch((cause: unknown) => ({ error: cause }));

    setFailure(error !== null);
  };

  return (
    <main class="grid min-h-dvh place-content-center px-6 text-center">
      <div class="card grid max-w-sm gap-5 p-8">
        <img
          src="/logo.png"
          alt="Amerik Vitamin"
          width={56}
          height={56}
          class="mx-auto size-14 rounded-[var(--radius-lg)] object-cover"
        />
        <div>
          <h1 class="display text-[22px] font-semibold tracking-tight">Amerik Vitamin</h1>
          <p class="mt-1 text-[14px] text-ink-2">Дэлгүүрийн удирдлагын самбар</p>
        </div>
        <button type="button" onClick={signIn} class="btn btn-primary btn-lg w-full">
          Google-ээр нэвтрэх
        </button>
        <Show when={failure()}>
          <p role="alert" class="text-[13.5px] font-medium text-bad">
            Нэвтэрч чадсангүй. Дахин оролдоно уу.
          </p>
        </Show>
      </div>
    </main>
  );
}
