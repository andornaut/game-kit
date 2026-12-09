import { describe, expect, it } from "vitest";

import { refusalPose } from "./refusal.ts";

const CUE = { shake: 3, stepMs: 80, steps: 4 };

describe("refusalPose", () => {
  it.each([
    [0, -3, true],
    [79, -3, true],
    [80, 3, false],
    [160, -3, true],
    [319, 3, false],
  ])("alternates at %i ms: shake %i, tinted %s", (ms, shake, tinted) => {
    expect(refusalPose(CUE, false, ms)).toEqual({ shake, tinted });
  });

  it.each([
    [0, 0, true],
    [20, 1.5, true],
    [40, 3, true],
    [60, 1.5, true],
    [100, 1.5, false],
  ])("glides out and back as yoyo at %i ms: shake %d, tinted %s", (ms, shake, tinted) => {
    const yoyo = { ...CUE, shakeMs: 40, shakeShape: "yoyo" as const };
    expect(refusalPose(yoyo, false, ms)).toEqual({ shake, tinted });
  });

  it("mirrors a negative shake", () => {
    expect(refusalPose({ ...CUE, shake: -2 }, false, 0)).toEqual({ shake: 2, tinted: true });
  });

  it("holds the tint without moving under reduced motion", () => {
    expect(refusalPose(CUE, true, 100)).toEqual({ shake: 0, tinted: true });
  });

  it.each([-1, 320, Number.NaN])("rests at %d ms", (ms) => {
    expect(refusalPose(CUE, false, ms)).toBeNull();
    expect(refusalPose(CUE, true, ms)).toBeNull();
  });
});
