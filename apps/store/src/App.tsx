import { createRouter, intentPreload } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";
import { Loading } from "solid-js";

import { CartContext, createCartState } from "./lib/cart";

import "./app.css";

const Router = createRouter({ routes: fileRoutes(pageRoutes), preloadLinks: intentPreload() });

export default function App() {
  return (
    <CartContext value={createCartState()}>
      <Router>{(props) => <Loading fallback={<main />}>{props.children}</Loading>}</Router>
    </CartContext>
  );
}
