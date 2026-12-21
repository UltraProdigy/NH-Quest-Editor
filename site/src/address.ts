// The address bar. Screens name themselves by routes like "#/quest/<id>"; the address shows them
// as plain paths (/quest/<id>, /recipe/<item>/<handler>/<page>; routes.ts has the list), with the
// version and review in the query. Paths reach the server, which lets the Worker give recipe links
// a preview picture. Old links with the route in the hash still open, and get the path form.

import { matchPath, pathOf, safeDecode } from './routes.ts';

/** Opened by the server's headless browser to take a link preview picture (src/preview.ts). */
export const previewMode = new URLSearchParams(location.search).has('preview');

/** A route with empty parts dropped ("#//item" -> "#/item"), as the address carries it. */
export const normRoute = (route: string) => '#/' + route.replace(/^#?\/?/, '').split('/').filter(Boolean).join('/');

/** A route's page name and the (decoded) parts after it. */
export function routeParts(route: string): { page: string; args: string[] } {
  const [page = '', ...args] = normRoute(route).slice(2).split('/').map(safeDecode);
  return { page, args };
}

/** The route the address names. */
export function currentRoute(): string {
  if (location.hash.startsWith('#/')) return normRoute(location.hash);
  const m = matchPath(location.pathname);
  const parts = m ? [m.page, ...m.args] : location.pathname.split('/');
  return '#/' + parts.filter(Boolean).map((p) => encodeURIComponent(safeDecode(p))).join('/');
}

/** The path for a route. */
export function pathFor(route: string): string {
  const { page, args } = routeParts(route);
  return page ? pathOf(page, args) : '/';
}

/** The address (path and query) for a route. */
export const addressFor = (route: string) => pathFor(route) + location.search;

/** Whether the address bar already shows a route, in the form addressFor gives it. */
export const showsRoute = (route: string) => !location.hash && addressFor(route) === location.pathname + location.search;
