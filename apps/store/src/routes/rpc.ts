import type { APIEvent } from "filesystem-routing/api";

import { fetchApi } from "../api/binding";

export const POST = async (event: APIEvent) => await fetchApi(event.request);
