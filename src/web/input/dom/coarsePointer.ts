// Whether the page's primary pointer is coarse (a touch screen), for per-frame touch control
// decisions.

export const COARSE_POINTER_QUERY = "(pointer: coarse)";

// The part of a window the query reads.
export interface CoarsePointerHost {
  matchMedia(query: string): { readonly matches: boolean };
}

// One query list per host, whose matches follows the device.
const queries = new WeakMap<object, { readonly matches: boolean }>();

// The host's one cached COARSE_POINTER_QUERY list's matches, read on each call, with no listener.
export function coarsePointer(host: CoarsePointerHost): boolean {
  let query = queries.get(host);
  if (query === undefined) {
    query = host.matchMedia(COARSE_POINTER_QUERY);
    queries.set(host, query);
  }
  return query.matches;
}
