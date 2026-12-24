import { createAuthClient } from "better-auth/client";
import { useSearchParams } from "@solidjs/router";
import { createSignal, onSettled, Show, useContext } from "solid-js";

import logoPatch from "../assets/sewn/patch-small.avif";
import peekingSun from "../assets/sewn/s6.avif";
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
      <img
        src={peekingSun}
        alt=""
        width={260}
        height={185}
        class="relative z-10 mx-auto -mb-2 h-auto w-36"
      />
      <div class="card grid max-w-sm gap-6 p-8">
        <div>
          <h1>
            <img
              src={logoPatch}
              alt="Amerik Vitamin"
              width={312}
              height={177}
              class="mx-auto h-auto w-52"
            />
          </h1>
          <p class="mt-3 text-[15px] font-semibold text-ink-2">Дэлгүүрийн удирдлагын самбар</p>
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
