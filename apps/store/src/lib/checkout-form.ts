import type { StoreConfigView } from "@amerik/contracts";

import { isRemoteDistrict } from "./mongolia";
import { formatCutoffTime, isValidPhone } from "./store-format";

export type PayMethod = "transfer" | "qpay";

export type CheckoutForm = {
  phone: string;
  name: string;
  fulfillment: "courier" | "pickup";
  region: "ub" | "aimag";
  district: string;
  address: string;
  aimag: string;
  aimagNote: string;
  notes: string;
  method: PayMethod;
};

export const emptyCheckoutForm = (config: StoreConfigView): CheckoutForm => ({
  phone: "",
  name: "",
  fulfillment: "courier",
  region: "ub",
  district: "",
  address: "",
  aimag: "",
  aimagNote: "",
  notes: "",
  method: config.khanAccountFull === null ? "qpay" : "transfer",
});

export const checkoutErrors = (form: CheckoutForm) => {
  const toUb = form.fulfillment === "courier" && form.region === "ub";
  const toAimag = form.fulfillment === "courier" && form.region === "aimag";

  return {
    phone: isValidPhone(form.phone) ? undefined : "8 оронтой утасны дугаараа бичнэ үү.",
    district: toUb && form.district.length === 0 ? "Дүүргээ сонгоно уу." : undefined,
    address:
      toUb && form.address.trim().length < 5 ? "Хороо, байр, орц, тоотоо бичнэ үү." : undefined,
    aimag: toAimag && form.aimag.length === 0 ? "Аймгаа сонгоно уу." : undefined,
  };
};

export type CheckoutErrors = ReturnType<typeof checkoutErrors>;

export const firstInvalidField = (errors: CheckoutErrors) =>
  (["phone", "district", "address", "aimag"] as const).find((field) => errors[field] !== undefined);

export const formattedAddress = (form: CheckoutForm) => {
  const detail = form.aimagNote.trim();

  return form.fulfillment === "pickup"
    ? null
    : form.region === "ub"
      ? `${form.district} дүүрэг, ${form.address.trim()}`
      : detail.length > 0
        ? `${form.aimag} аймаг · Замын унаа (${detail})`
        : `${form.aimag} аймаг · Замын унаа`;
};

export const deliveryEta = (form: CheckoutForm, config: StoreConfigView, beforeCutoff: boolean) => {
  const cutoff = formatCutoffTime(config);

  return form.fulfillment === "pickup"
    ? "Төлбөр орсны дараа бид залгаж, авах хаяг, цагаа тохирно."
    : form.region === "aimag"
      ? beforeCutoff
        ? `${cutoff}-аас өмнө төлбөл өнөөдөр замын унаанд өгнө. Унааны зардлыг хүлээн авагч төлнө.`
        : "Маргааш замын унаанд өгнө. Унааны зардлыг хүлээн авагч төлнө."
      : isRemoteDistrict(form.district)
        ? "Алслагдсан дүүрэгт маргааш хүргэнэ."
        : beforeCutoff
          ? `${cutoff}-аас өмнө төлбөл өнөөдөр хүргэлтэд гарна.`
          : "Маргааш хүргэлтэд гарна.";
};
