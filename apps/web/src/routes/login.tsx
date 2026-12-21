import { createAuthClient } from "better-auth/client";
import { createSignal, Show } from "solid-js";

const authClient = createAuthClient();

export default function Login() {
  const [failure, setFailure] = createSignal<string>();

  const signIn = async () => {
    const { error } = await authClient.signIn.social({
      provider: "google",
      callbackURL: "/",
    });

    const _failed = error !== null ? setFailure(error.message ?? error.statusText) : undefined;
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
          {(message) => <p class="text-[13.5px] font-medium text-bad">{message()}</p>}
        </Show>
      </div>
    </main>
  );
}
