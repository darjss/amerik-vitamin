import { IMAGE_HOST } from "@amerik/contracts";
import * as Cloudflare from "@alchemy.run/cloudflare";
import { retain } from "alchemy/RemovalPolicy";
import * as Effect from "effect/Effect";

import { deployStage } from "./stage";

export const ProductImages = deployStage.pipe(
  Effect.flatMap((stage) =>
    Cloudflare.R2.Bucket("ProductImages", {
      domains: stage === "production" ? [{ name: IMAGE_HOST }] : [],
    }),
  ),
  retain(),
);

export const imageOrigin = deployStage.pipe(
  Effect.map((stage) => (stage === "production" ? `https://${IMAGE_HOST}` : "/img")),
);
