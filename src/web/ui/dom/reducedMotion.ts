// The device's reduced-motion preference, for a game's default before the player chooses.

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

// The part of a window the preference reads. A host without matchMedia has no preference.
export interface ReducedMotionHost {
  matchMedia?(query: string): { readonly matches: boolean };
}

// One query list per host, whose matches follows the device.
const queries = new WeakMap<object, { readonly matches: boolean }>();

// Whether the device asks for reduced motion now: the host's one cached REDUCED_MOTION_QUERY list,
// its matches read on each call, with no listener. False with no host, no matchMedia, or a
// matchMedia or matches that throws; a failed lookup is tried again on the next call.
export function prefersReducedMotion(host: ReducedMotionHost | undefined): boolean {
  if (host === undefined) {
    return false;
  }
  try {
    let query = queries.get(host);
    if (query === undefined) {
      query = host.matchMedia?.(REDUCED_MOTION_QUERY);
      if (query === undefined) {
        return false;
      }
      queries.set(host, query);
    }
    return query.matches;
  } catch {
    return false;
  }
}
