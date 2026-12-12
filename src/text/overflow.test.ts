import { describe, expect, it } from "vitest";

import { overflowOf } from "./overflow.ts";

describe("overflowOf", () => {
  it.each<[string, number, number, number, number, string]>([
    ["fits", 3, 488, 3, 488, ""],
    ["too many lines", 3, 488, 4, 400, "4 lines of 3"],
    ["too wide", 1, 162, 1, 170, "170px wide in 162px"],
    ["both", 3, 488, 4, 530, "4 lines of 3, 530px wide in 488px"],
  ])("tells text that %s", (_case, most, room, lines, widest, overflow) => {
    expect(overflowOf(most, room, lines, widest)).toBe(overflow);
  });
});
