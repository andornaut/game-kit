import { expect, it, vi } from "vitest";

import { COARSE_POINTER_QUERY, coarsePointer } from "./coarsePointer.ts";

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
