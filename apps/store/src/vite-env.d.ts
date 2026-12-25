/// <reference types="vite-plus/client" />
/// <reference types="@solidjs/vite-plugin/boundary-modules" />
/// <reference types="@solidjs/vite-plugin/virtual-solid-manifest" />
/// <reference types="../file-routes.d.ts" />

declare module "virtual:amerik-inline-css" {
  export const inlineCss: {
    readonly href: string;
    readonly css: string;
  };
  export const homeCss: {
    readonly href: string;
    readonly css: string;
  };
}
