# Store design system

The store looks like embroidered cloth: cream linen, stitched patches, felt photos, thread and buttons. `apps/store` builds that look from Tailwind tokens and the components in `apps/store/src/ui`. `@shadcn/lint` checks it on every `vp check`.

## Where things live

| Need                                                                   | Home                                                      |
| ---------------------------------------------------------------------- | --------------------------------------------------------- |
| Colours, type sizes, weights, radius, shadows, breakpoints, animations | `@theme` in `apps/store/src/app.css`                      |
| Cloth effects a token cannot express                                   | `@utility` in `apps/store/src/styles/fabric.css`          |
| Scroll-pinned home scenes                                              | `apps/store/src/styles/scenes.css`                        |
| Buttons, text, patches, forms, dialogs, photos, loaders, the bag       | `apps/store/src/ui`                                       |
| Artwork                                                                | `apps/store/public/sewn`, drawn with `components/Art.tsx` |

The default Tailwind colour, type, radius, shadow and breakpoint scales are cleared. A class outside `@theme` produces nothing and fails lint.

## Share images

The picture Facebook and Messenger show for a link is 1200x630. Home and the neutral store image are finished files in `apps/store/public/share`. Product, category and brand images are a template from that folder plus live photos and text, drawn by Cloudflare Images from the URL that `apps/store/src/lib/share-image.ts` builds. Text boxes there match the templates, so change both together. No price goes on them, because Facebook keeps an image long after a price changes.

## Components

- `Button.tsx`: `Button` and `ButtonLink` take `tone` (`cloth`, `ink`, `butter`, `sky`). `cloth` is the one main action on a screen. Also `IconButton`, `CloseButton`, `TextLink` and `TextButton`.
- `Text.tsx`: `Heading` takes `as` for the level and `size` (`display`, `title`, `section`, `label`) for the look.
- `Patch.tsx`: `Patch` is the stitched panel. `pad` sets the padding and `rows` adds dashed dividers.
- `Form.tsx`: `Field` wraps `Input`, `TextArea` and `Select` with a label, hint and error. `Chip`, `ChipLink`, `Choice` and `ChoiceLink` are for picking.
- `Dialog.tsx`: a native `<dialog>` from the `left` or `middle`, or as the cart's `bag` on the right.
- `Photo.tsx`: `PhotoPatch` frames a product photo.
- `Tabletop.tsx`: a product's cut-out standing on the gingham tablecloth, with at most one small sewn charm that matches what is inside (fish for omega, sun for D3, orange for vitamin C, crystal for minerals, bolt for sport, moon for sleep). Product cards use it when `shop.photo_cutouts` has a cut-out of the product's first photo, and fall back to `PhotoPatch` when it does not. A new first photo needs a new cut-out.
- `Pocket.tsx`: a cloth pocket link with artwork or a product photo standing in it.
- `BrandPatch.tsx`: a cloth patch link with the brand's name stitched on it, or its own unaltered logo on a cream label. Logos live in `public/brands` on one 480×168 canvas, evened out by visual weight.
- `Bag.tsx`: `BagMouth` is the open bag with product photos standing in it, and `BagFront` is its cloth front at any size. `TiedBag.tsx` packs and ties it once. Their CSS modules load with the component, so the bag costs the first page nothing.
- `Loader.tsx`: `ShelfLoader`, `ProductLoader` and `SewingLoader`. A loader has the size of what it replaces and shows something being sewn, never grey bars.

## Rules lint checks

- Feature code gives a `ui` component layout classes only: margin, width, grid position. A different look is a new variant in `apps/store/src/ui`.
- No raw colours, inline styles or unknown classes. Arbitrary values are for layout only.
- Class names are complete strings outside `apps/store/src/ui`, so Tailwind can find them.

## Rules lint cannot check

- Product photos sit on plain white, except the cut-outs on product cards. No blend mode, filter or texture goes over either.
- Cut-outs are finished 360 and 720 px files, so the store never asks Cloudflare to resize them. `saveCutout` points a photo at its files.
- Changed artwork gets a new filename, because `/sewn/*` is cached for 7 days.
- Hero artwork has a phone source and a wide source. Never stretch the phone one across a desktop.
- A pinned scene must read correctly without scroll-driven animation: one caption, no loose props.
- Motion has a still version under `prefers-reduced-motion`.

## Adding a variant

1. Look for an existing prop that already says it.
2. Add the value to the component's variant table, with tokens only.
3. Add a token to `@theme` when a value has a meaning of its own. Add an `@utility` only for effects Tailwind cannot write.
4. Look at it at 390 and 1440 px.
