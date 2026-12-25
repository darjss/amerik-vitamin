import { For, Show } from "solid-js";

import type { CheckoutErrors, CheckoutForm, UpdateForm } from "../lib/checkout-form";
import { setField } from "../lib/checkout-form";
import { AIMAGS, UB_DISTRICTS } from "../lib/mongolia";
import { Chip, Field, Select, TextArea } from "../ui/Form";

export function CheckoutDelivery(props: {
  form: CheckoutForm;
  errors: Partial<CheckoutErrors>;
  eta: string;
  update: UpdateForm;
}) {
  return (
    <>
      <Field label="Хаана хүргэх вэ?" labelAnchor="region-label" hint={props.eta}>
        <div class="grid grid-cols-2 gap-2.5" role="radiogroup" aria-labelledby="region-label">
          <Chip
            kind="half"
            checked={props.form.region === "ub"}
            onSelect={() => setField(props.update, "region", "ub")}
          >
            Улаанбаатар
          </Chip>
          <Chip
            kind="half"
            checked={props.form.region === "aimag"}
            onSelect={() => setField(props.update, "region", "aimag")}
          >
            Орон нутаг
          </Chip>
        </div>
      </Field>

      <Show
        when={props.form.region === "ub"}
        fallback={
          <>
            <Field label="Аймаг" control="checkout-aimag" error={props.errors.aimag}>
              <Select
                id="checkout-aimag"
                value={props.form.aimag}
                aria-invalid={props.errors.aimag ? "true" : undefined}
                aria-describedby="checkout-aimag-error"
                onChange={(event) => setField(props.update, "aimag", event.currentTarget.value)}
              >
                <option value="">Аймгаа сонгоно уу</option>
                <For each={AIMAGS} keyed={false}>
                  {(name) => <option value={name()}>{name()}</option>}
                </For>
              </Select>
            </Field>
            <Field
              label="Сум, хүлээн авагч, унаа"
              control="checkout-aimag-note"
              hint="Унаанд өгсний дараа жолоочийн дугаарыг SMS-ээр явуулна."
            >
              <TextArea
                id="checkout-aimag-note"
                rows={4}
                value={props.form.aimagNote}
                placeholder="Сум, хүлээн авагчийн нэр, утас. Таньдаг унаа байвал бичээрэй."
                onInput={(event) => setField(props.update, "aimagNote", event.currentTarget.value)}
              />
            </Field>
          </>
        }
      >
        <Field label="Дүүрэг" labelAnchor="district-label" error={props.errors.district}>
          <div class="flex flex-wrap gap-2" role="radiogroup" aria-labelledby="district-label">
            <For each={UB_DISTRICTS} keyed={false}>
              {(name, index) => (
                <Chip
                  anchor={index === 0 ? "checkout-district" : undefined}
                  checked={props.form.district === name()}
                  onSelect={() => setField(props.update, "district", name())}
                >
                  {name()}
                </Chip>
              )}
            </For>
          </div>
        </Field>
        <Field label="Хаяг" control="checkout-address" error={props.errors.address}>
          <TextArea
            id="checkout-address"
            rows={5}
            autocomplete="street-address"
            value={props.form.address}
            aria-invalid={props.errors.address ? "true" : undefined}
            aria-describedby="checkout-address-error"
            placeholder="Хороо, хороолол эсвэл гудамж, байр, орц, орцны код, давхар, тоот"
            onInput={(event) => setField(props.update, "address", event.currentTarget.value)}
          />
        </Field>
      </Show>
    </>
  );
}
