// The address bar. Screens name themselves by routes like "#/quest/<id>"; the address shows them
// as plain paths (/quest/<id>, /recipe/<item>/<handler>/<page>), with the version and review in the
// query. Paths reach the server, which lets the Worker give recipe links a preview picture.
// Old links with the route in the hash still open, and get the path form.

/** Opened by the server's headless browser to take a link preview picture (src/preview.ts). */
export const previewMode = new URLSearchParams(location.search).has('preview');

/** A route with empty parts dropped ("#//item" -> "#/item"), as the address carries it. */
export const normRoute = (route: string) => '#/' + route.replace(/^#?\/?/, '').split('/').filter(Boolean).join('/');

/** The route the address names. */
export function currentRoute(): string {
  if (location.hash.startsWith('#/')) return normRoute(location.hash);
  const parts = location.pathname.split('/').filter(Boolean);
  return '#/' + parts.map((p) => encodeURIComponent(safeDecode(p))).join('/');
}

function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** encodeURIComponent, but keeping what a path can carry as it is (item keys' ":" and "@"). */
const pathPart = (s: string) => encodeURIComponent(s).replace(/%3A/g, ':').replace(/%40/g, '@');

/** The address (path and query) for a route. */
export function addressFor(route: string): string {
  const parts = normRoute(route).slice(2).split('/').filter(Boolean);
  return '/' + parts.map((p) => pathPart(safeDecode(p))).join('/') + location.search;
}

/** Whether the address bar already shows a route, in the form addressFor gives it. */
export const showsRoute = (route: string) => !location.hash && addressFor(route) === location.pathname + location.search;
