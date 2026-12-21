import type { HttpEffect } from "alchemy/Http";
import * as Cloudflare from "@alchemy.run/cloudflare";

export class ApiWorker extends Cloudflare.Worker<ApiWorker, { fetch: HttpEffect }>()("Api") {}
