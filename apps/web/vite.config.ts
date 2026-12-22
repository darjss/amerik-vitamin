import { cloudflare } from "@cloudflare/vite-plugin";
import { fileRoutes } from "filesystem-routing/vite";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import Icons from "unplugin-icons/vite";
import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

const LOOPBACK_REMOTE = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const devSessionCookiePlugin = (): Plugin => ({
  name: "amerik-dev-session-cookie",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const remote = req.socket.remoteAddress ?? "";
      const devToken = process.env.DEV_SESSION_COOKIE;
      const existing = req.headers.cookie ?? "";

      const pair = `better-auth.session_token=${devToken}`;

      req.headers.cookie =
        devToken && LOOPBACK_REMOTE.has(remote) && !existing.includes("better-auth.session_token=")
          ? existing
            ? `${existing}; ${pair}`
            : pair
          : req.headers.cookie;

      next();
    });
  },
});

const workerSsr =
  process.env.ALCHEMY_CLOUDFLARE_VITE_INJECTED === "1"
    ? []
    : [cloudflare({ viteEnvironment: { name: "ssr" } })];

export default defineConfig({
  optimizeDeps: { exclude: ["@ui-sdk/core"] },
  environments: {
    client: {
      build: {
        target: "es2023",
        rolldownOptions: {
          external: [/^cloudflare:/u],
          optimization: {
            inlineConst: true,
            pifeForModuleWrappers: true,
          },
        },
      },
    },
    ssr: { build: { rolldownOptions: { external: [/^cloudflare:/u] } } },
  },
  plugins: [
    devSessionCookiePlugin(),
    ...workerSsr,
    tailwindcss(),
    solid({
      extensions: [".jsx", ".tsx"],
      ssr: true,
      start: { middleware: "./src/middleware.ts", renderMode: "async" },
    }),
    fileRoutes({ httpMethods: true, types: true }),
    Icons({ compiler: "solid" }),
  ],
  root: import.meta.dirname,
  server: {
    host: "127.0.0.1",
    port: 3001,
  },
});
