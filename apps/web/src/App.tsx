import { isServer } from "@solidjs/web";
import { createRouter, intentPreload, useLocation } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import type { JSX } from "@solidjs/web";
import { Loading, Show } from "solid-js";
import { pageRoutes } from "virtual:file-routes";

import { serverLayer } from "./api/binding";
import { WebLayer } from "./api/client";
import { createRuntime, RuntimeContext } from "./api/solid-effect";
import { createHeldSteps, HeldSteps } from "./orders";
import { ZoomProvider } from "./photos";
import { AppShell } from "./shell";
import { ThemeProvider } from "./theme";

import "@fontsource-variable/onest/wght.css";
import "@fontsource-variable/unbounded/wght.css";
import "./app.css";

const Router = createRouter({ routes: fileRoutes(pageRoutes), preloadLinks: intentPreload() });

function Layout(props: { children: JSX.Element }) {
  const location = useLocation();
  const isLogin = () => location.pathname === "/login";

  return (
    <Show when={!isLogin()} fallback={props.children}>
      <AppShell>{props.children}</AppShell>
    </Show>
  );
}

export default function App() {
  return (
    <RuntimeContext value={createRuntime(isServer ? serverLayer : WebLayer)}>
      <ThemeProvider>
        <HeldSteps value={createHeldSteps()}>
          <ZoomProvider>
            <Router>
              {(props) => (
                <Layout>
                  <Loading fallback={<div class="p-6" />}>{props.children}</Loading>
                </Layout>
              )}
            </Router>
          </ZoomProvider>
        </HeldSteps>
      </ThemeProvider>
    </RuntimeContext>
  );
}
