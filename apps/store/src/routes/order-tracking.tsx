import { InfoPage } from "../components/InfoPage";
import { useNavigate } from "@solidjs/router";
import { createSignal } from "solid-js";

import { FACEBOOK_PAGE_URL } from "../lib/seo";
import { Button, TextLink } from "../ui/Button";
import { Field, Input } from "../ui/Form";
import { Patch } from "../ui/Patch";
import { Heading } from "../ui/Text";

const extractOrderToken = (raw: string): string | undefined => {
  const trimmed = raw.trim();
  const pathMatch = /\/(?:order|pay)\/([^/?#\s]+)/u.exec(trimmed);
  const candidate = pathMatch?.[1] ?? trimmed;
  const cleaned = candidate.replace(/^\/+|\/+$/u, "");

  return cleaned.length >= 4 && !cleaned.includes(" ") && !cleaned.includes("/")
    ? cleaned
    : undefined;
};

export default function OrderTrackingPage() {
  const navigate = useNavigate();
  const [input, setInput] = createSignal("");
  const [errorMsg, setErrorMsg] = createSignal<string>();

  const handleSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const token = extractOrderToken(input());

    const _handled = token
      ? navigate(`/order/${encodeURIComponent(token)}`)
      : setErrorMsg("Messenger эсвэл SMS-ээр ирсэн захиалгын холбоос эсвэл кодоо оруулна уу.");
  };

  return (
    <InfoPage
      title="Захиалга хянах"
      lead="Messenger эсвэл SMS-ээр ирсэн холбоос эсвэл захиалгын кодоо оруулна уу"
      seoTitle="Захиалга хянах | Amerik Vitamin"
      seoDescription={() =>
        "Amerik Vitamin - захиалгынхаа төлөвийг хянах. Messenger эсвэл SMS-ээр ирсэн холбоосоо оруулан шалгана уу."
      }
      canonical="/order-tracking"
    >
      {() => (
        <>
          <Patch>
            <form onSubmit={handleSubmit}>
              <Field
                label="Захиалга хянах холбоос эсвэл код"
                control="order-tracking-input"
                error={errorMsg()}
              >
                <Input
                  id="order-tracking-input"
                  type="text"
                  value={input()}
                  onInput={(event) => {
                    setInput(event.currentTarget.value);
                    setErrorMsg(undefined);
                  }}
                  placeholder="https://amerikvitamin.mn/order/..."
                />
              </Field>
              <Button type="submit" class="mt-4 w-full">
                Төлөв шалгах
              </Button>
            </form>
          </Patch>

          <Patch class="mt-5">
            <Heading size="label">Холбоосоо хаанаас олох вэ?</Heading>
            <p class="mt-2">
              Захиалга баталгаажсаны дараа бид таны Facebook Messenger эсвэл утсанд SMS-ээр захиалга
              хянах хувийн холбоос илгээдэг. Хэрэв холбоосоо алдсан бол{" "}
              <TextLink href={FACEBOOK_PAGE_URL} target="_blank" rel="noopener noreferrer">
                Facebook хуудсаар
              </TextLink>{" "}
              бидэнд мессеж бичээрэй.
            </p>
          </Patch>
        </>
      )}
    </InfoPage>
  );
}
