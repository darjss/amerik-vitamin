import { ButtonLink } from "../ui/Button";
import { Heading } from "../ui/Text";
import { Art } from "./Art";

export function Problem(props: { message?: string }) {
  return (
    <div class="mx-auto max-w-lg px-4 py-16 text-center">
      <Art name="s4" width={230} height={220} class="mx-auto mb-5 w-40" />
      <Heading as="h1">Алдаа гарлаа</Heading>
      <p class="mt-2 text-md text-ink-muted">
        {props.message ?? "Хуудсыг ачаалж чадсангүй. Дахин оролдоно уу."}
      </p>
      <ButtonLink tone="ink" href="/" class="mt-6">
        Нүүр хуудас руу буцах
      </ButtonLink>
    </div>
  );
}
