import { createRuntime, RuntimeContext, serverLayer, WebLayer } from "@amerik/sdk";
import { isServer } from "@solidjs/web";
import { createRouter, intentPreload, useLocation } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import type { JSX } from "@solidjs/web";
import { Loading, Show } from "solid-js";
import { pageRoutes } from "virtual:file-routes";

import { ZoomProvider } from "./components/Photos";
import { AppShell } from "./components/Shell";
import { createHeldSteps, HeldSteps } from "./features/orders/OrdersView";
import { createPackTicks, PackTicks } from "./features/pack/ticks";
import { createReads, Reads } from "./lib/reads";

import "@fontsource-variable/onest/wght.css";
import "@fontsource-variable/unbounded/wght.css";
import "./app.css";

const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  preloadLinks: intentPreload(),
});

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
      <Reads value={createReads()}>
        <HeldSteps value={createHeldSteps()}>
          <PackTicks value={createPackTicks()}>
            <ZoomProvider>
              <Router>
                {(props) => (
                  <Layout>
                    <Loading fallback={<div class="p-6" />}>{props.children}</Loading>
                  </Layout>
                )}
              </Router>
            </ZoomProvider>
          </PackTicks>
        </HeldSteps>
      </Reads>
    </RuntimeContext>
  );
}
