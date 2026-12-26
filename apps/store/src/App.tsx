import { createRouter, eagerPreload, intentPreload, viewportPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";
import { Errored, lazy, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";

import { Analytics } from "./components/Analytics";
import { Crash } from "./components/Crash";
import { onceLoaded } from "./lib/after-load";
import { CartContext, createCartState } from "./lib/cart";
import { clientHistory, usePageTurns } from "./lib/page-turn";

import "./app.css";

const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  preloadLinks: [
    intentPreload(),
    eagerPreload({ data: true }),
    onceLoaded(viewportPreload({ data: true, delay: 200 })),
  ],
  history: clientHistory,
  scrollRestoration: true,
});

const PageLoader = lazy(() => import("./ui/Loader").then((mod) => ({ default: mod.PageLoader })));

function Page(props: { children?: JSX.Element }) {
  const slowTurn = usePageTurns();

  return (
    <Loading
      on={slowTurn()}
      fallback={
        <main class="min-h-(--room)" style={{ "--room": `${slowTurn()?.room ?? 0}px` }}>
          <Loading fallback={null}>
            <div class="sticky top-0">
              <PageLoader to={slowTurn()?.to ?? ""} />
            </div>
          </Loading>
        </main>
      }
    >
      {props.children}
    </Loading>
  );
}

export default function App() {
  const cart = createCartState();

  return (
    <CartContext value={cart}>
      <Router>
        {(props) => (
          <>
            <Analytics />
            <Errored fallback={(error, retry) => <Crash error={error()} retry={retry} />}>
              <Page>{props.children}</Page>
            </Errored>
          </>
        )}
      </Router>
    </CartContext>
  );
}
