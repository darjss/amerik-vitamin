import type { OrderSource, ProductForm } from "@amerik/contracts";
import CookieIcon from "~icons/ph/cookie";
import DropIcon from "~icons/ph/drop";
import GlobeIcon from "~icons/ph/globe";
import JarIcon from "~icons/ph/jar";
import MessengerIcon from "~icons/ph/messenger-logo";
import NotebookIcon from "~icons/ph/notebook";
import PhoneIcon from "~icons/ph/phone";
import PillIcon from "~icons/ph/pill";
import StoreIcon from "~icons/ph/storefront";

import type { Icon } from "../components/Ui";

export const sourceIcon: Record<OrderSource, Icon> = {
  messenger_bot: MessengerIcon,
  messenger_human: MessengerIcon,
  web: GlobeIcon,
  brand_site: GlobeIcon,
  phone: PhoneIcon,
  walk_in: StoreIcon,
  notebook: NotebookIcon,
};

export const formIcon: Record<ProductForm, Icon> = {
  softgel: PillIcon,
  capsule: PillIcon,
  tablet: PillIcon,
  chewable: CookieIcon,
  gummy: CookieIcon,
  lozenge: CookieIcon,
  powder: JarIcon,
  liquid: DropIcon,
  drops: DropIcon,
  other: JarIcon,
};
