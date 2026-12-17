// Whether the page's primary pointer is coarse (a touch screen), and whether the device has a
// touch screen at all, for per-frame touch control decisions.

import { COARSE_POINTER_QUERY } from "../../../input/index.ts";

export { COARSE_POINTER_QUERY };
export const TOUCH_SCREEN_QUERY = "(any-pointer: coarse)";

// The part of a window the query reads.
export interface CoarsePointerHost {
  matchMedia(query: string): { readonly matches: boolean };
}

// The part of a window touchScreen reads.
export interface TouchScreenHost extends CoarsePointerHost {
  readonly navigator: { readonly maxTouchPoints: number };
}

// One query list per host, whose matches follows the device.
const queries = new WeakMap<object, { readonly matches: boolean }>();
const touchQueries = new WeakMap<object, { readonly matches: boolean }>();

// The host's one cached COARSE_POINTER_QUERY list's matches, read on each call, with no listener.
export function coarsePointer(host: CoarsePointerHost): boolean {
  let query = queries.get(host);
  if (query === undefined) {
    query = host.matchMedia(COARSE_POINTER_QUERY);
    queries.set(host, query);
  }
  return query.matches;
}

// Whether the device has a touch screen, whatever its primary pointer, such as a laptop whose
// primary pointer is a fine trackpad: any coarse pointer (the host's one cached
// TOUCH_SCREEN_QUERY list, read on each call) or touch points on its navigator. It adds no
// listener.
export function touchScreen(host: TouchScreenHost): boolean {
  let query = touchQueries.get(host);
  if (query === undefined) {
    query = host.matchMedia(TOUCH_SCREEN_QUERY);
    touchQueries.set(host, query);
  }
  return query.matches || host.navigator.maxTouchPoints > 0;
}
