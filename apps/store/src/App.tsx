import { createRouter, intentPreload, viewportPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";
import { Errored, Loading } from "solid-js";

import { Analytics } from "./components/Analytics";
import { CrashProblem } from "./components/Problem";
import { CartContext, createCartState } from "./lib/cart";

import "./app.css";

const Router = createRouter({
  routes: fileRoutes(pageRoutes),
  preloadLinks: [intentPreload(), viewportPreload({ data: true, delay: 250 })],
});

export default function App() {
  const cart = createCartState();

  return (
    <CartContext value={cart}>
      <Router>
        {(props) => (
          <>
            <Analytics />
            <Errored fallback={(error, retry) => <CrashProblem error={error()} retry={retry} />}>
              <Loading fallback={<main />}>{props.children}</Loading>
            </Errored>
          </>
        )}
      </Router>
    </CartContext>
  );
}
