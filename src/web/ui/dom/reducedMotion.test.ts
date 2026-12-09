import { expect, it, vi } from "vitest";

import { prefersReducedMotion, REDUCED_MOTION_QUERY } from "./reducedMotion.ts";

it("keeps one query list per host and reads its matches on each call", () => {
  const list = { matches: false };
  const matchMedia = vi.fn(() => list);
  const host = { matchMedia };
  expect(prefersReducedMotion(host)).toBe(false);
  list.matches = true;
  expect(prefersReducedMotion(host)).toBe(true);
  expect(matchMedia.mock.calls).toEqual([[REDUCED_MOTION_QUERY]]);

  const other = { matchMedia: vi.fn(() => ({ matches: false })) };
  expect(prefersReducedMotion(other)).toBe(false);
  expect(other.matchMedia).toHaveBeenCalledOnce();
});

it("is false with no host, no matchMedia or a throwing matchMedia", () => {
  let fail = true;
  const host = {
    matchMedia: vi.fn(() => {
      if (fail) {
        throw new Error("unavailable");
      }
      return { matches: true };
    }),
  };
  expect([
    prefersReducedMotion(undefined),
    prefersReducedMotion({}),
    prefersReducedMotion(host),
  ]).toEqual([false, false, false]);
  fail = false;
  expect(prefersReducedMotion(host)).toBe(true);
});

it("is false when matches throws", () => {
  const host = {
    matchMedia: () => ({
      get matches(): boolean {
        throw new Error("gone");
      },
    }),
  };
  expect(prefersReducedMotion(host)).toBe(false);
});
