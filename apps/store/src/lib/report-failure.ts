import type { StoreFailure } from "./store-failure";

const PRIVATE_SCREENS = ["checkout", "pay", "order"] as const;

export type FailedStep = "page" | "qpay" | "script";

export type FailedTag = StoreFailure["tag"] | "Crash" | "Uncaught";

const reported = new Set<string>();

export const reportFailure = (
  key: string | undefined,
  host: string,
  step: FailedStep,
  tag: FailedTag,
) => {
  const page = window.location.pathname.split("/")[1];
  const screen = PRIVATE_SCREENS.find((name) => name === page);
  const failure = `${screen} ${step} ${tag}`;

  const send = () => {
    reported.add(failure);

    void fetch(`${host}/i/v0/e/`, {
      method: "POST",
      keepalive: true,
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event: "store_error",
        distinct_id: crypto.randomUUID(),
        properties: { screen, step, tag, $process_person_profile: false, $geoip_disable: true },
      }),
    }).catch((error) => console.warn("The error report was not sent", error));
  };

  return key && screen && !reported.has(failure) ? send() : undefined;
};
