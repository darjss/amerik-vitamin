import type { APIEvent } from "filesystem-routing/api";

import { fetchApi } from "../../api/binding";

export const GET = async (event: APIEvent) => await fetchApi(event.request);
