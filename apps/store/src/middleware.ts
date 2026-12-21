import routes from "virtual:file-routes";
import type { RequestEvent } from "@solidjs/web";
import { createAPIHandler } from "filesystem-routing/api";

const api = createAPIHandler(routes);

export default [(event: RequestEvent, next: () => Promise<Response>) => api(event.request, next)];
