import { cloudflare } from "@cloudflare/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import solid from "@solidjs/vite-plugin";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

const LOOPBACK_REMOTE = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

// Strictly dev-server-only cookie helper (`apply: "serve"`).
// Never runs in builds and never ships in any Worker bundle.
const devSessionCookiePlugin = (): Plugin => ({
  name: "amerik-dev-session-cookie",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const remote = req.socket.remoteAddress ?? "";
      const devToken = process.env.DEV_SESSION_COOKIE;
      const existing = req.headers.cookie ?? "";

      if (
        devToken &&
        LOOPBACK_REMOTE.has(remote) &&
        !existing.includes("better-auth.session_token=")
      ) {
        const pair = `better-auth.session_token=${devToken}`;
        req.headers.cookie = existing ? `${existing}; ${pair}` : pair;
      }

      next();
    });
  },
});

// Alchemy's Website.Vite injects the Cloudflare plugin itself; the plugin is
// only added for a plain `vp build`.
const workerSsr =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1"
    ? []
    : [cloudflare({ viteEnvironment: { name: "ssr" } })];

export default defineConfig({
  environments: {
    // The ssr bundle runs in workerd, where `cloudflare:*` modules are
    // builtins. The client graph reaches the same specifier through binding.ts
    // on a branch `isServer` eliminates, so it must be external there too.
    client: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
    ssr: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
  },
  plugins: [
    devSessionCookiePlugin(),
    ...workerSsr,
    solid({
      extensions: [".jsx", ".tsx"],
      ssr: true,
      start: { middleware: "./src/middleware.ts", renderMode: "async" },
    }),
    // Each page is its own chunk: first load drops from ~159 KB to ~125 KB
    // gzipped, and the sign-in client stays out of every other page.
    fileRoutes({ httpMethods: true, types: true }),
    Icons({ compiler: "solid" }),
  ],
  resolve: {
    alias: { "styled-system": `${import.meta.dirname}/styled-system` },
  },
  root: import.meta.dirname,
  server: {
    host: "127.0.0.1",
    port: 3001,
  },
});
