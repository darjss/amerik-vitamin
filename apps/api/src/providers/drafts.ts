import { DraftId, DraftNotFound, ProductDraft, ProductForm } from "@amerik/contracts";
import type { DraftSource } from "@amerik/contracts";
import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import { Base64 } from "effect/encoding";
import { FetchHttpClient, HttpClient, HttpServerRequest, HttpServerResponse } from "effect/http";

import { imageOrigin, ProductImages } from "../../infra/images";
import {
  IMAGE_CACHE_CONTROL,
  IMAGES_CACHE_TAG,
  imageCacheTag,
  NO_STORE_CACHE_CONTROL,
} from "../http/edge-cache";
import { decodeBase64Image, storeImageBytes, storeOptionalImageBytes } from "./images";
import type { AmazonPage } from "./firecrawl";
import { Facts, Firecrawl, firecrawlConfig } from "./firecrawl";
import type { Part } from "./model";
import { Model, modelConfig, WRITER } from "./model";
import { catalogOptions, existingProduct } from "../domain/products";

export type DraftInput = {
  readonly source:
    | { readonly _tag: "amazon"; readonly url: string }
    | { readonly _tag: "photo"; readonly key: string };
  readonly categories: ReadonlyArray<{ readonly slug: string; readonly name: string }>;
  readonly brands: ReadonlyArray<string>;
};

const retried = { retries: { limit: 3, delay: "10 seconds", backoff: "exponential" } } as const;

const retriedOnce = { retries: { limit: 1, delay: "10 seconds" } } as const;

const Bottle = Schema.Struct({
  benefits: Schema.Array(Schema.String),
  brand: Schema.String,
  product: Schema.String,
  strength: Schema.String,
  count: Schema.NullOr(Schema.Int),
  query: Schema.String,
});

type Bottle = typeof Bottle.Type;

const Fields = Schema.Struct({
  brand: Schema.String,
  category: Schema.String,
  line: Schema.String,
  potency: Schema.NullOr(Schema.String),
  count: Schema.Int,
  form: ProductForm,
  flavor: Schema.NullOr(Schema.String),
  base: Schema.NullOr(Schema.String),
  servingSize: Schema.NullOr(Schema.Int),
  servings: Schema.NullOr(Schema.Int),
  dailyUnits: Schema.NullOr(Schema.Int),
});

type Fields = typeof Fields.Type;

const Copy = Schema.Struct({
  description: Schema.String,
  note: Schema.String,
  lineMn: Schema.String,
  flavorMn: Schema.NullOr(Schema.String),
  baseMn: Schema.NullOr(Schema.String),
});

const Indexes = Schema.Struct({ indexes: Schema.Array(Schema.Int) });

const Same = Schema.Struct({ same: Schema.Boolean, why: Schema.String });

const IherbLabel = Schema.Struct({
  same: Schema.Boolean,
  why: Schema.String,
  gtin: Schema.NullOr(Schema.String),
  label: Facts,
});

const readBottlePrompt = `This is a photo of a dietary supplement bottle or box.
Read the label. Return JSON:
{"benefits": ["verbatim ingredient benefit statements visible on the bottle, empty array if none"], "brand": "brand as printed", "product": "product name as printed, with the carrier oil if the label names one", "strength": "amount per serving as printed, or empty",
 "count": units in the bottle as an integer or null, "query": "an Amazon search for this exact bottle: brand, product, strength, count"}`;

const pickPrompt = (wanted: string, store: string, results: ReadonlyArray<{ title: string }>) =>
  `We want this exact product: ${wanted}
${store} search results:
${results.map((result, index) => `${index} | ${result.title}`).join("\n")}

Which results could be this exact product: same brand, same strength, one bottle with the same count? A multi-pack or another count is not it. A title that leaves out the strength can still be it.
Return {"indexes": [up to 3 result numbers, most likely first]}, or an empty list.`;

const samePrompt = (wanted: string, page: AmazonPage) =>
  `We want this exact product: ${wanted}
Amazon page: ${JSON.stringify({ title: page.title, brand: page.brand, facts: page.facts })}
Is the page this exact product: same brand, same strength, one bottle with the same count, and the same carrier oil when ours names one? Return {"same": boolean, "why": "short reason"}.`;

const ownFactsPrompt = (page: AmazonPage) =>
  `Amazon listing: ${page.title}
Supplement facts read off its page: ${JSON.stringify(page.facts)}
Are these facts this listing's own product: its active ingredients at its strength? Amazon pages carry other products' panels, so vitamin D3 facts on a turmeric listing are not. Return {"same": boolean, "why": "short reason"}.`;

const iherbPrompt = (wanted: string, listing: string) =>
  `We want this exact product:
${wanted}

An iHerb listing, as markdown:
${listing}

Is the listing this exact product? It must have the same brand, the same amount of each active ingredient per serving, the same count and the same form.
When the product we want lists other ingredients, the carrier oil must be the same too: the same vitamins in sunflower seed oil and in coconut oil are two different products.
It must be the same formula: a listing whose title names an ingredient ours doesn't, or leaves out one ours names, is a different product (a plain Myo + D-Chiro Inositol is not the one "with MTHF Folate + Vitamin D3").
Then read the listing's label as printed, in English, whether or not it is the same product.
Return JSON:
{"same": boolean, "why": "short reason",
 "gtin": "the UPC digits from the listing, or null",
 "label": {"servingSize": "as printed, e.g. 2 Softgels", "servingsPerContainer": number or null,
  "facts": [{"name": "Supplement Facts row name as printed", "amount": "amount per serving as printed", "dailyValue": "% daily value as printed, † when not established, or null when blank"}],
  "otherIngredients": ["each other ingredient as printed"],
  "allergens": ["what the label says it contains, e.g. Fish (anchovy), Soy"],
  "freeOf": ["what the label says it is free of, e.g. Gluten, Dairy"],
  "suggestedUse": "as printed, or null", "warnings": "as printed, or null",
  "certifications": ["seals and certifications the listing names, e.g. Non-GMO Project Verified, cGMP, third-party tested"]}}`;

const fieldsPrompt = (
  facts: string,
  input: DraftInput,
  page: AmazonPage | null,
) => `Supplement product facts:
${facts}
Amazon description: ${JSON.stringify(page?.description.slice(0, 3000) ?? null)}

The label, when there is one, is the source of truth for amounts, serving size, servings and ingredients.
Return the shop's catalog fields as JSON:
{"brand": "the brand; when it is one of ${JSON.stringify(input.brands)}, spell it exactly that way",
 "category": one of ${input.categories.map((category) => `"${category.slug}" (${category.name})`).join(", ")},
 "line": "the product line in English, e.g. Magnesium Glycinate",
 "potency": "the main amount or amounts per serving, e.g. 5,000 IU / 100 mcg, or null",
 "count": how many the bottle holds as an integer,
 "form": one of ${ProductForm.literals.map((form) => `"${form}"`).join(", ")},
 "flavor": "flavor if it has one, else null",
 "base": "the carrier oil, or null",
 "servingSize": units per serving as an integer or null,
 "servings": servings per container as an integer or null,
 "dailyUnits": units per day as an integer or null}
Rules:
- line: without brand, strength, count, form, flavor or carrier oil, and without marketing words like High Absorption or Advanced unless they are the trade name. Keep a trade name whole, with words like Kid's in it (Ultimate Omega, Super Enzymes, PepZin GI, Kid's Super Daily D3 + K2).
- potency: the strength printed on the front of the bottle, at most three amounts in the front's order, numbers with thousands commas, one unit per amount (IU when the label gives both mcg and IU), joined with " / ", no words like "per serving" or "per capsule", e.g. "5,000 IU / 100 mcg", "1,500 mg / 1,200 mg / 1,000 mg". Never every supplement facts row: a B complex, a multi-ingredient formula or a blend without one headline amount is null. Leave out minor additions like black pepper extract, and give a compound's amount, not its elemental part (magnesium glycinate 400 mg, not 60 mg / 400 mg).
- form "drops" is a dropper bottle; count is then the drops in the bottle. Other liquids are "liquid" with count in mL. A powder's count is its grams. Otherwise count is the pieces.
- servingSize is units per serving, servings is servings per container, dailyUnits is units per day at the label's lowest stated adult dose (servingSize times the times per day).
- base: the carrier oil when the active ingredient sits in one, e.g. "sunflower seed oil", "coconut oil", "MCT oil", "olive oil", "soybean oil". Null when the oil is itself the product (fish oil, krill oil) or there is no carrier.
- Use "kids" only for a product made for children.`;

const claims =
  /эмчил|эдгээ(?!р)|хамгаал|урьдчилан\s+сэргийл|үр\s+дүн\p{L}*\s+баталгаа|эмийн\s+оронд|эм(?:ийг)?\s+орло|—|–|[“”‘’]|!/giu;

const bannedIn = (description: string, hasBenefits: boolean) => [
  ...new Set([
    ...(description.match(claims) ?? []),
    ...(hasBenefits
      ? []
      : (description.match(/дэмж|сайжруул|дархлаа|эрүүл мэнд|тайвшруул|бэхжүүл|нөхөн сэргээ/giu) ??
        [])),
  ]),
];

const copyPrompt = (
  facts: string,
  fields: Fields,
  retry: ReadonlyArray<string>,
) => `Write a product description in Mongolian (Cyrillic) for a small Ulaanbaatar shop that sells American supplements. Customers read it on their phones.

Use these product facts. Amazon metadata is for identification only. Never add an ingredient, amount, certification or origin that isn't there.
${facts}

Three short paragraphs, 60 to 120 words in all:
1. What it is: the brand, the main ingredient in Mongolian, the form, the amount per serving as on the label, and how many units. If the facts give servings, say how long one bottle lasts at the label's dose.
2. What's inside: the supplement facts per serving. When a compound and its elemental amount both appear, give both so nobody reads more than there is.
3. How to take it, as the label says, and who it's for if the label says. Mention what it's free of only if the label lists it.

Rules:
- Mention what an ingredient supports only as stated in bottlePhoto.benefits. If absent or empty, omit benefits entirely. Never infer benefits from Amazon or the product name. Keep the label's qualifications. Never claim the product prevents, treats or cures disease, replaces medicine or guarantees results.
- No praise words, no exclamation marks, no emojis, no dashes as punctuation, no curly quotes. Plain text paragraphs, no markdown.
- Natural Mongolian, addressing the reader as "та". Brand and trade names stay in Latin letters. Units as on the label: мг, мкг, IU.
- A serving is "нэг удаагийн хэмжээ". Translate ingredient sources into Mongolian.
- If facts disagree (servings times serving size isn't the count), trust the count, skip the days estimate, and explain the conflict in "note" in Mongolian. Never mention it in the description.
${retry.length > 0 ? `\nYour last version used banned words or characters: ${retry.join(", ")}. Rewrite without them.` : ""}
Also put the shop's catalog fields into natural Mongolian Cyrillic, brand and trade names in Latin letters:
line ${JSON.stringify(fields.line)}, flavor ${JSON.stringify(fields.flavor)}, carrier oil ${JSON.stringify(fields.base)}.
Return JSON: {"description": "...", "note": "a doubt for the shop owner in Mongolian, or empty",
 "lineMn": "the line alone, without form, strength, count, flavor or oil, e.g. Магнийн глицинат, Д3 + К2 аминдэм; a trade name stays whole in Latin, e.g. Ultimate Omega, Kid's Super Daily D3 + K2",
 "flavorMn": "the flavor as a noun that reads before амттай, e.g. Нимбэг, or null when there is no flavor",
 "baseMn": "the carrier oil as short as the English, in the form that says where it sits, e.g. кокосын тосонд, MCT тосонд, or null when there is no carrier oil"}`;

const photosPrompt = `These are one supplement's Amazon photos, numbered from 0.
Keep only photos where the product is the subject: the bottle or box from the front, back or side, the label, the supplement facts panel, or capsules next to the bottle.
Drop lifestyle photos with people, brand-story, sustainability, partner or charity banners, infographics that list benefits or health effects, comparison charts, and near-duplicates of a photo you keep.
Put the clearest front-of-bottle photo first. Keep at least one if any shows the bottle.
Return {"indexes": [photo numbers in display order]}.`;

const describe = (bottle: Bottle) =>
  [
    bottle.brand,
    bottle.product,
    bottle.strength,
    bottle.count === null ? "" : `${bottle.count} count`,
  ]
    .filter(Boolean)
    .join(" ");

const factsText = (
  bottle: Bottle | null,
  page: AmazonPage | null,
  printed: Effect.Success<ReturnType<typeof findLabel>>,
) =>
  JSON.stringify(
    {
      bottlePhoto: bottle,
      amazon: page && {
        title: page.title,
        brand: page.brand,
        category: page.category,
      },
      label: printed && { ...printed.label, servingsPerContainer: printed.servingsPerContainer },
    },
    null,
    1,
  );

type Bucket = Cloudflare.R2.ReadWriteBucketClient;

const readBottle = (bucket: Bucket, key: string) =>
  Effect.gen(function* () {
    const rawObject = yield* bucket.get(key);

    const object = yield* rawObject === null
      ? Effect.die(`draft photo ${key} is gone`)
      : Effect.succeed(rawObject);

    const mime = object.httpMetadata?.contentType ?? "image/jpeg";
    const encoded = Base64.encode(yield* object.bytes());

    const content: ReadonlyArray<Part> = [
      { type: "text", text: readBottlePrompt },
      { type: "image_url", image_url: { url: `data:${mime};base64,${encoded}` } },
    ];

    return yield* (yield* Model).json(Bottle, content);
  });

const firstMatching = <A, B, E, R>(
  items: ReadonlyArray<A>,
  probe: (item: A) => Effect.Effect<Option.Option<B>, E, R>,
): Effect.Effect<Option.Option<B>, E, R> => {
  const [head, ...tail] = items;

  return head === undefined
    ? Effect.succeed(Option.none())
    : probe(head).pipe(
        Effect.flatMap(
          Option.match({
            onSome: (found) => Effect.succeed(Option.some(found)),
            onNone: () => firstMatching(tail, probe),
          }),
        ),
      );
};

const pickLikely = Effect.fn("pickLikely")(function* pickLikely<Found extends { title: string }>(
  wanted: string,
  store: string,
  results: ReadonlyArray<Found>,
) {
  const { indexes } =
    results.length === 0
      ? { indexes: [] }
      : yield* (yield* Model).json(Indexes, pickPrompt(wanted, store, results));

  return indexes.slice(0, 3).flatMap((index) => results[index] ?? []);
});

const findOnAmazon = (bottle: Bottle) =>
  Effect.gen(function* () {
    const firecrawl = yield* Firecrawl;
    const model = yield* Model;
    const wanted = describe(bottle);
    const results = yield* firecrawl.searchAmazon(bottle.query || wanted);
    const likely = yield* pickLikely(wanted, "Amazon", results.slice(0, 16));

    return yield* firstMatching(likely, (result) =>
      firecrawl.amazonPage(`https://www.amazon.com/dp/${result.asin}`).pipe(
        Effect.catchTag("AmazonBlocked", () => Effect.succeed(null)),
        Effect.flatMap((page) =>
          page === null
            ? Effect.succeed(Option.none())
            : model
                .json(Same, samePrompt(wanted, page))
                .pipe(Effect.map(({ same }) => (same ? Option.some(page) : Option.none()))),
        ),
      ),
    ).pipe(Effect.map(Option.getOrNull));
  });

const findLabel = (bottle: Bottle | null, page: AmazonPage | null) =>
  Effect.gen(function* () {
    const firecrawl = yield* Firecrawl;
    const model = yield* Model;

    const wanted = JSON.stringify({
      bottlePhoto: bottle,
      amazon: page && { title: page.title, brand: page.brand, facts: page.facts },
    });

    const query = page === null ? (bottle === null ? "" : describe(bottle)) : page.title;
    const results = query === "" ? [] : yield* firecrawl.searchIherb(query);

    const likely = yield* pickLikely(wanted, "iHerb", results);

    const fromIherb = yield* firstMatching(likely, (result) =>
      firecrawl.iherbPage(result.url).pipe(
        Effect.flatMap((listing) =>
          listing === null
            ? Effect.succeed(Option.none())
            : model.json(IherbLabel, iherbPrompt(wanted, listing)).pipe(
                Effect.map((read) => {
                  const { servingsPerContainer, ...label } = read.label;

                  return read.same
                    ? Option.some({
                        label: { ...label, source: result.url },
                        servingsPerContainer,
                        gtin: read.gtin,
                      })
                    : Option.none();
                }),
              ),
        ),
      ),
    );

    return yield* Option.match(fromIherb, {
      onSome: Effect.succeed,
      onNone: () => {
        const facts = page?.facts;

        return page === null || facts === null || facts === undefined
          ? Effect.succeed(null)
          : model.json(Same, ownFactsPrompt(page)).pipe(
              Effect.map(({ same }) => {
                const { servingsPerContainer, ...label } = facts;

                return same
                  ? { label: { ...label, source: page.url }, servingsPerContainer, gtin: null }
                  : null;
              }),
            );
      },
    });
  });

const writeCopy = (facts: string, fields: Fields, hasBenefits: boolean) =>
  Effect.gen(function* () {
    const model = yield* Model;
    const first = yield* model.json(Copy, copyPrompt(facts, fields, []), WRITER);
    const hits = bannedIn(first.description, hasBenefits);

    const copy =
      hits.length === 0 ? first : yield* model.json(Copy, copyPrompt(facts, fields, hits), WRITER);

    return { ...copy, bannedWords: bannedIn(copy.description, hasBenefits) };
  });

const units = {
  softgel: ["softgels", "зөөлөн капсул"],
  capsule: ["capsules", "капсул"],
  tablet: ["tablets", "шахмал"],
  chewable: ["chewable tablets", "зажилдаг шахмал"],
  gummy: ["gummies", "гамми"],
  lozenge: ["lozenges", "хөхдөг шахмал"],
  powder: ["g powder", "г нунтаг"],
  liquid: ["mL liquid", "мл шингэн"],
  drops: ["drops", "дусал"],
  other: ["units", "ширхэг"],
} satisfies Record<ProductForm, readonly [string, string]>;

const productNames = (
  fields: Fields,
  mn: { readonly lineMn: string; readonly flavorMn: string | null; readonly baseMn: string | null },
) => {
  const [unitEn, unitMn] = units[fields.form];

  const potencyMn = fields.potency
    ?.replaceAll(/\bmcg\b/gu, "мкг")
    .replaceAll(/\bmg\b/gu, "мг")
    .replaceAll(/\bmL\b/gu, "мл");

  const name =
    `${fields.line}${fields.potency ? ` ${fields.potency}` : ""}, ${fields.count} ${unitEn}` +
    (fields.flavor ? `, ${fields.flavor} flavor` : "") +
    (fields.base ? `, in ${fields.base}` : "");

  const nameMn =
    `${mn.lineMn}${potencyMn ? ` ${potencyMn}` : ""}, ${fields.count} ${unitMn}` +
    (mn.flavorMn ? `, ${mn.flavorMn} амттай` : "") +
    (mn.baseMn ? `, ${mn.baseMn}` : "");

  return { name, nameMn };
};

const keepPhotos = (bucket: Bucket, origin: string, page: AmazonPage, prefix: string) =>
  Effect.gen(function* () {
    const content: ReadonlyArray<Part> = [
      { type: "text", text: photosPrompt },
      ...page.images.map((url) => ({ type: "image_url" as const, image_url: { url } })),
    ];

    const { indexes } =
      page.images.length === 0 ? { indexes: [] } : yield* (yield* Model).json(Indexes, content);

    const kept = [...new Set(indexes)].flatMap((index) => page.images[index] ?? []);
    const chosen = kept.length > 0 ? kept : page.images.slice(0, 1);
    const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk);

    const stored = yield* Effect.forEach(
      chosen,
      (url) =>
        Effect.gen(function* () {
          const bytes = yield* http
            .get(url)
            .pipe(Effect.flatMap((response) => response.arrayBuffer));

          const saved = yield* storeOptionalImageBytes(bucket, prefix, new Uint8Array(bytes));

          return saved === undefined ? undefined : `${origin}/${saved.key}`;
        }),
      { concurrency: 4 },
    );

    return stored.filter((url): url is string => url !== undefined);
  });

export const servePhoto = Effect.fn("servePhoto")(function* servePhoto(bucket: Bucket) {
  const request = yield* HttpServerRequest.HttpServerRequest;

  const key = decodeURIComponent(new URL(request.url, "http://local").pathname).replace(
    /^\/img\//u,
    "",
  );

  const object = yield* bucket.get(key).pipe(Effect.orDie);

  return yield* Option.match(Option.fromNullOr(object), {
    onNone: () =>
      Effect.succeed(
        HttpServerResponse.empty({
          status: 404,
          headers: { "cache-control": NO_STORE_CACHE_CONTROL },
        }),
      ),
    onSome: (found) => {
      const etag = found.httpEtag;

      const cacheHeaders = {
        "cache-control": IMAGE_CACHE_CONTROL,
        "cache-tag": `${IMAGES_CACHE_TAG},${imageCacheTag(key)}`,
        "x-content-type-options": "nosniff",
        etag,
      };

      const ifNoneMatch = request.headers["if-none-match"];
      const notModified = ifNoneMatch !== undefined && ifNoneMatch.trim() === etag;

      return notModified
        ? Effect.succeed(HttpServerResponse.empty({ status: 304, headers: cacheHeaders }))
        : found.bytes().pipe(
            Effect.orDie,
            Effect.map((bytes) =>
              HttpServerResponse.uint8Array(bytes, {
                contentType: found.httpMetadata?.contentType ?? "image/jpeg",
                headers: cacheHeaders,
              }),
            ),
          );
    },
  });
});

export class Drafts extends Context.Service<
  Drafts,
  {
    readonly workflow: Cloudflare.WorkflowHandle<DraftInput, ProductDraft>;
    readonly bucket: Bucket;
    readonly origin: string;
  }
>()("amerik/Drafts") {}

export const uploadProductImage = Effect.fn("uploadProductImage")(function* uploadProductImage(
  data: string,
) {
  const { bucket, origin } = yield* Drafts;
  const bytes = yield* decodeBase64Image(data);
  const stored = yield* storeImageBytes(bucket, "products", bytes);

  return { url: `${origin}/${stored.key}` };
});

export const startDraft = Effect.fn("startDraft")(function* startDraft(source: DraftSource) {
  const { workflow, bucket } = yield* Drafts;
  const options = yield* catalogOptions();

  const input = yield* Match.valueTags(source, {
    amazon: (amazon): Effect.Effect<DraftInput["source"]> => Effect.succeed(amazon),
    photo: ({ jpeg }) =>
      Effect.gen(function* () {
        const bytes = yield* decodeBase64Image(jpeg).pipe(Effect.orDie);
        const stored = yield* storeImageBytes(bucket, "uploads", bytes).pipe(Effect.orDie);

        return { _tag: "photo" as const, key: stored.key };
      }),
  });

  const instance = yield* workflow.create({
    params: { source: input, ...options },
    retention: { successRetention: "30 days", errorRetention: "7 days" },
  });

  return yield* Schema.decodeEffect(DraftId)(instance.id).pipe(Effect.orDie);
});

export const getDraft = Effect.fn("getDraft")(function* getDraft(draftId: DraftId) {
  const { workflow } = yield* Drafts;

  const status = yield* workflow.get(draftId).pipe(
    Effect.flatMap((instance) => instance.status()),
    Effect.catchDefect(() => Effect.fail(new DraftNotFound({ draftId }))),
  );

  return yield* Match.value(status.status).pipe(
    Match.when("complete", () =>
      Schema.decodeUnknownEffect(ProductDraft)(status.output).pipe(
        Effect.orDie,
        Effect.flatMap((draft) =>
          existingProduct(draft.asin, draft.gtin).pipe(
            Effect.map((existing) => ({
              _tag: "ready" as const,
              draft,
              existing,
            })),
          ),
        ),
      ),
    ),
    Match.whenOr("errored", "terminated", () =>
      Effect.succeed({
        _tag: "failed" as const,
        reason:
          status.error?.message === "not_a_product_page"
            ? ("not_a_product_page" as const)
            : ("failed" as const),
      }),
    ),
    Match.orElse(() => Effect.succeed({ _tag: "running" as const })),
  );
});

export class ProductDraftWorkflow extends Cloudflare.Workflow<ProductDraftWorkflow>()(
  "ProductDraft",
  Effect.gen(function* () {
    const services = yield* Layer.build(
      Layer.mergeAll(
        Model.layer(yield* modelConfig),
        Firecrawl.layer(yield* firecrawlConfig),
        FetchHttpClient.layer,
      ),
    );

    const bucket = yield* Cloudflare.R2.ReadWriteBucket(yield* ProductImages);
    const origin = yield* imageOrigin;

    return Effect.fn(function* (input: DraftInput) {
      const event = yield* Cloudflare.Workflows.WorkflowEvent;
      const { task } = Cloudflare.Workflows;
      const photo = Predicate.isTagged(input.source, "photo") ? input.source : null;

      const bottle =
        photo === null ? null : yield* task("read-photo", readBottle(bucket, photo.key), retried);

      const page = yield* task(
        "find-amazon",
        Match.valueTags(input.source, {
          amazon: ({ url }) => Firecrawl.use((it) => it.amazonPage(url)),
          photo: () => (bottle === null ? Effect.succeed(null) : findOnAmazon(bottle)),
        }),
        retriedOnce,
      );

      yield* page === null && bottle === null
        ? Effect.die(new Error("not_a_product_page"))
        : Effect.void;

      const printed = yield* task("label", findLabel(bottle, page), retried);
      const facts = factsText(bottle, page, printed);

      const fields = yield* task(
        "fields",
        Model.use((model) => model.json(Fields, fieldsPrompt(facts, input, page))),
        retried,
      );

      const { lineMn, flavorMn, baseMn, ...copy } = yield* task(
        "copy",
        writeCopy(facts, fields, (bottle?.benefits?.length ?? 0) > 0),
        retried,
      );

      const fromAmazon =
        page === null
          ? []
          : yield* task(
              "photos",
              keepPhotos(bucket, origin, page, `products/${page.asin}/${event.instanceId}`),
              retried,
            );

      const images =
        fromAmazon.length > 0 || photo === null ? fromAmazon : [`${origin}/${photo.key}`];

      const draft: ProductDraft = {
        ...fields,
        ...productNames(fields, { lineMn, flavorMn, baseMn }),
        ...copy,
        images,
        asin: page?.asin ?? null,
        gtin: printed?.gtin ?? null,
        label: printed?.label ?? null,
        amazonUrl: page?.url ?? null,
        amazonTitle: page?.title ?? null,
        amazonCents: page?.cents ?? null,
        photoOnly: page === null,
      };

      return draft;
    }, Effect.provideContext(services));
  }),
) {}
