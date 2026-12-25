import type { APIEvent } from "filesystem-routing/api";

import { redirect301 } from "../lib/seo";

export const GET = ({ request }: APIEvent) => redirect301(`/c/all${new URL(request.url).search}`);
