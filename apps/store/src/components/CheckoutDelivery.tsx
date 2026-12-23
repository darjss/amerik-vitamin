import { money } from "@amerik/sdk/format";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";

import type { CheckoutErrors, CheckoutForm } from "../lib/checkout-form";
import { AIMAGS, UB_DISTRICTS } from "../lib/mongolia";

function Chip(props: {
  anchor?: string;
  checked: boolean;
  onSelect: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      id={props.anchor}
      type="button"
      role="radio"
      class="chip"
      aria-checked={props.checked ? "true" : "false"}
      onClick={() => props.onSelect()}
    >
      {props.children}
    </button>
  );
}

export function FieldError(props: { anchor: string; message: string | undefined }) {
  return (
    <Show when={props.message}>
      {(message) => (
        <p id={props.anchor} role="alert">
          {message()}
        </p>
      )}
    </Show>
  );
}

export function CheckoutDelivery(props: {
  form: CheckoutForm;
  errors: Partial<CheckoutErrors>;
  deliveryFee: number;
  eta: string;
  update: (change: (draft: CheckoutForm) => void) => void;
}) {
  const selectDistrict = (district: string) =>
    props.update((draft) => {
      draft.district = district;
    });

  return (
    <>
      <div class="field">
        <span class="label" id="fulfillment-label">
          Яаж авах вэ?
        </span>
        <div class="halves" role="radiogroup" aria-labelledby="fulfillment-label">
          <Chip
            checked={props.form.fulfillment === "courier"}
            onSelect={() =>
              props.update((draft) => {
                draft.fulfillment = "courier";
              })
            }
          >
            Хүргүүлэх
            <small>{money(props.deliveryFee)}</small>
          </Chip>
          <Chip
            checked={props.form.fulfillment === "pickup"}
            onSelect={() =>
              props.update((draft) => {
                draft.fulfillment = "pickup";
              })
            }
          >
            Очиж авах
            <small>Үнэгүй</small>
          </Chip>
        </div>
        <p>{props.eta}</p>
      </div>

      <Show when={props.form.fulfillment === "courier"}>
        <div class="field">
          <span class="label" id="region-label">
            Хаана хүргэх вэ?
          </span>
          <div class="halves" role="radiogroup" aria-labelledby="region-label">
            <Chip
              checked={props.form.region === "ub"}
              onSelect={() =>
                props.update((draft) => {
                  draft.region = "ub";
                })
              }
            >
              Улаанбаатар
            </Chip>
            <Chip
              checked={props.form.region === "aimag"}
              onSelect={() =>
                props.update((draft) => {
                  draft.region = "aimag";
                })
              }
            >
              Орон нутаг
            </Chip>
          </div>
        </div>

        <Show
          when={props.form.region === "ub"}
          fallback={
            <>
              <div class="field">
                <label for="checkout-aimag">Аймаг</label>
                <select
                  id="checkout-aimag"
                  value={props.form.aimag}
                  aria-invalid={props.errors.aimag ? "true" : undefined}
                  aria-describedby="checkout-aimag-error"
                  onChange={(event) => {
                    const { value } = event.currentTarget;
                    props.update((draft) => {
                      draft.aimag = value;
                    });
                  }}
                >
                  <option value="">Аймгаа сонгоно уу</option>
                  <For each={AIMAGS} keyed={false}>
                    {(name) => <option value={name()}>{name()}</option>}
                  </For>
                </select>
                <FieldError anchor="checkout-aimag-error" message={props.errors.aimag} />
              </div>
              <div class="field">
                <label for="checkout-aimag-note">Сум, хүлээн авагч, унаа</label>
                <textarea
                  id="checkout-aimag-note"
                  rows={4}
                  value={props.form.aimagNote}
                  placeholder="Сум, хүлээн авагчийн нэр, утас. Таньдаг унаа байвал бичээрэй."
                  onInput={(event) => {
                    const { value } = event.currentTarget;
                    props.update((draft) => {
                      draft.aimagNote = value;
                    });
                  }}
                />
                <p>Унаанд өгсний дараа жолоочийн дугаарыг SMS-ээр явуулна.</p>
              </div>
            </>
          }
        >
          <div class="field">
            <span class="label" id="district-label">
              Дүүрэг
            </span>
            <div class="chips" role="radiogroup" aria-labelledby="district-label">
              <For each={UB_DISTRICTS} keyed={false}>
                {(name, index) => (
                  <Chip
                    anchor={index === 0 ? "checkout-district" : undefined}
                    checked={props.form.district === name()}
                    onSelect={() => selectDistrict(name())}
                  >
                    {name()}
                  </Chip>
                )}
              </For>
            </div>
            <FieldError anchor="checkout-district-error" message={props.errors.district} />
          </div>
          <div class="field">
            <label for="checkout-address">Хаяг</label>
            <textarea
              id="checkout-address"
              rows={5}
              autocomplete="street-address"
              value={props.form.address}
              aria-invalid={props.errors.address ? "true" : undefined}
              aria-describedby="checkout-address-error"
              placeholder="Хороо, хороолол эсвэл гудамж, байр, орц, орцны код, давхар, тоот"
              onInput={(event) => {
                const { value } = event.currentTarget;
                props.update((draft) => {
                  draft.address = value;
                });
              }}
            />
            <FieldError anchor="checkout-address-error" message={props.errors.address} />
          </div>
        </Show>
      </Show>
    </>
  );
}
