import { useNavigate } from "@solidjs/router";
import { action, createOptimistic, createSignal, Show } from "solid-js";

import { InfoPage } from "../components/InfoPage";
import { findOrderAction } from "../frames/store-actions";
import { replyOrOffline } from "../lib/store-failure";
import { isValidPhone } from "../lib/store-format";
import { Button, FacebookLink } from "../ui/Button";
import { Field, Input, PhoneInput } from "../ui/Form";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

const ORDER_NUMBER = /^[0-9A-Za-z]{1,12}$/u;

const NO_MATCH =
  "Ийм захиалга олдсонгүй. Захиалгын дугаар, утасны дугаараа шалгаад дахин оролдоорой.";

const readOrderNumber = (raw: string) => {
  const number = raw.replaceAll(/[\s#№]/gu, "");

  return ORDER_NUMBER.test(number) ? number : undefined;
};

const readPrivateCode = (raw: string) => {
  const trimmed = raw.trim();
  const code = /\/(?:order|pay)\/([^/?#\s]+)/u.exec(trimmed)?.[1] ?? trimmed;

  return /^[\w.-]{13,}$/u.test(code) ? code : undefined;
};

export default function OrderTrackingPage() {
  const navigate = useNavigate();
  const [written, setWritten] = createSignal("");
  const [phone, setPhone] = createSignal("");
  const [numberError, setNumberError] = createSignal<string>();
  const [phoneError, setPhoneError] = createSignal<string>();
  const [failure, setFailure] = createSignal<string>();
  const [busy, setBusy] = createOptimistic(false);

  const open = (code: string) => navigate(`/order/${encodeURIComponent(code)}`);

  const clearErrors = () => {
    setNumberError(undefined);
    setPhoneError(undefined);
    setFailure(undefined);
  };

  const find = action(async function* findOrder(number: string, phoneNumber: string) {
    setBusy(true);
    const found = await replyOrOffline(findOrderAction({ number, phone: phoneNumber }));
    yield;

    const _shown = found.ok
      ? open(found.token)
      : setFailure(found.failure.tag === "TrackingNotFound" ? NO_MATCH : found.failure.text);
  });

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    clearErrors();
    const number = readOrderNumber(written());
    const code = number ? undefined : readPrivateCode(written());
    const goodPhone = isValidPhone(phone());

    const _marked = code
      ? undefined
      : (setNumberError(number ? undefined : "Захиалгын дугаараа бичнэ үү."),
        setPhoneError(goodPhone ? undefined : "8 оронтой утасны дугаараа бичнэ үү."));

    return code ? open(code) : number && goodPhone ? void find(number, phone()) : undefined;
  };

  return (
    <InfoPage
      title="Захиалга хянах"
      lead="Захиалгын дугаар, утасны дугаараа бичээрэй."
      seoDescription={() =>
        "Amerik Vitamin - захиалгынхаа явцыг хянах. Захиалгын дугаар, утасны дугаараа бичээд шалгаарай."
      }
      canonical="/order-tracking"
    >
      {() => (
        <>
          <Patch>
            <form onSubmit={handleSubmit} novalidate class="space-y-5">
              <Field label="Захиалгын дугаар" control="tracking-number" error={numberError()}>
                <Input
                  id="tracking-number"
                  big
                  type="text"
                  autocomplete="off"
                  autocapitalize="characters"
                  value={written()}
                  aria-invalid={numberError() ? "true" : undefined}
                  aria-describedby="tracking-number-error"
                  onInput={(event) => {
                    setWritten(event.currentTarget.value);
                    clearErrors();
                  }}
                />
              </Field>
              <Field label="Захиалахдаа өгсөн утас" control="tracking-phone" error={phoneError()}>
                <PhoneInput
                  id="tracking-phone"
                  big
                  value={phone()}
                  aria-invalid={phoneError() ? "true" : undefined}
                  aria-describedby="tracking-phone-error"
                  onPhone={(value) => {
                    setPhone(value);
                    clearErrors();
                  }}
                />
              </Field>
              <Show when={failure()}>
                {(message) => (
                  <p role="alert" class="font-semibold text-danger">
                    {message()}
                  </p>
                )}
              </Show>
              <Button type="submit" class="w-full" disabled={busy()}>
                {busy() ? "Хайж байна…" : "Захиалгаа харах"}
              </Button>
            </form>
          </Patch>

          <Patch class="mt-5">
            <Heading size="label">Дугаараа мэдэхгүй байна уу?</Heading>
            <p class="mt-2">
              Захиалгын дугаар бидний илгээсэн SMS-д # тэмдгийн ард бий. Олохгүй бол{" "}
              <FacebookLink>Facebook хуудсаар</FacebookLink> бичээрэй.
            </p>
          </Patch>
        </>
      )}
    </InfoPage>
  );
}
