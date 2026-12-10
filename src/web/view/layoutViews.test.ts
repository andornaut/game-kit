import { describe, expect, it } from "vitest";

import { logicalView } from "../../view/playView.ts";
import { largestLogicalView, layoutViews } from "./layoutViews.ts";

describe("largestLogicalView", () => {
  it("is the notched phone's logical view, about 782.69x360, for a 2:1 landscape game", () => {
    const base = { height: 360, width: 720 };
    const view = largestLogicalView("landscape", base);
    expect(view.width).toBeCloseTo(782.69, 2);
    expect(view.height).toBeCloseTo(360, 9);
  });

  it("is the tallest view for a portrait game", () => {
    const base = { height: 560, width: 360 };
    const view = largestLogicalView("portrait", base);
    expect(view.width).toBeCloseTo(360, 9);
    expect(view.height).toBeCloseTo((874 * 360) / 402, 9);
  });

  it("holds every view's logical view for a base wider than the notched phone", () => {
    const base = { height: 360, width: 900 };
    const view = largestLogicalView("landscape", base);
    expect(view.width).toBe(900);
    expect(view.height).toBeCloseTo((402 * 900) / 874, 9);
    for (const { css } of layoutViews("landscape", base)) {
      const shown = logicalView(base, css);
      expect(view.width).toBeGreaterThanOrEqual(shown.width);
      expect(view.height).toBeGreaterThanOrEqual(shown.height);
    }
  });
});
