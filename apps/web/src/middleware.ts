import routes from "virtual:file-routes";
import type { RequestEvent } from "@solidjs/web";
import { createAPIHandler } from "filesystem-routing/api";

const api = createAPIHandler(routes);

const noindex = async (_event: RequestEvent, next: () => Promise<Response>) => {
  const response = await next();
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex");

  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  });
};

const dashboardPages = /^\/(?:(?:orders|products|arrivals)(?:\/.*)?|pack|count|cockpit)?$/u;

const sessionCookie = /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/u;

const signedIn = async (event: RequestEvent, next: () => Promise<Response>) => {
  const { pathname } = new URL(event.request.url);
  const cookie = event.request.headers.get("cookie") ?? "";

  return dashboardPages.test(pathname) && !sessionCookie.test(cookie)
    ? Response.redirect(new URL("/login", event.request.url), 302)
    : await next();
};

export default [
  noindex,
  signedIn,
  (event: RequestEvent, next: () => Promise<Response>) => api(event.request, next),
];
