import { expect, it, vi } from "vitest";

import {
  COARSE_POINTER_QUERY,
  coarsePointer,
  TOUCH_SCREEN_QUERY,
  touchScreen,
} from "./coarsePointer.ts";

it("keeps one query list per host and reads its matches on each call", () => {
  const list = { matches: true };
  const host = { matchMedia: vi.fn(() => list) };
  const other = { matchMedia: vi.fn(() => ({ matches: false })) };
  expect([coarsePointer(host), coarsePointer(other)]).toEqual([true, false]);
  list.matches = false;
  expect(coarsePointer(host)).toBe(false);
  expect(host.matchMedia.mock.calls).toEqual([[COARSE_POINTER_QUERY]]);
  expect(other.matchMedia).toHaveBeenCalledOnce();
});

it("finds a touch screen behind a fine primary pointer, from any coarse pointer or touch points", () => {
  const list = { matches: false };
  const navigator = { maxTouchPoints: 0 };
  const host = { matchMedia: vi.fn(() => list), navigator };
  expect(touchScreen(host)).toBe(false);
  navigator.maxTouchPoints = 10;
  expect(touchScreen(host)).toBe(true);
  navigator.maxTouchPoints = 0;
  list.matches = true;
  expect(touchScreen(host)).toBe(true);
  expect(host.matchMedia.mock.calls).toEqual([[TOUCH_SCREEN_QUERY]]);
  // Its own list, beside the primary pointer's.
  expect(coarsePointer(host)).toBe(true);
  expect(host.matchMedia.mock.calls).toEqual([[TOUCH_SCREEN_QUERY], [COARSE_POINTER_QUERY]]);
});
