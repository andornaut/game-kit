import { describe, expect, it } from "vitest";

import type { EdgeBox, Rect } from "../rect.ts";
import { layoutViews, NOTCHED_PHONE } from "../web/view/layoutViews.ts";
import {
  edgeOffsets,
  hudRect,
  logicalView,
  NO_INSETS,
  placeArea,
  type PlayArea,
  playView,
  safeGameArea,
  safeInsets,
  safeRect,
  viewScale,
} from "./playView.ts";
import { renderFit, topCentredViewport } from "./renderScale.ts";

// A landscape game drawn for 720x360 and a portrait one for 360x560.
const LANDSCAPE = { height: 360, width: 720 };
const PORTRAIT = { height: 560, width: 360 };
const CENTRED: PlayArea = { align: "centre", base: LANDSCAPE };
const PHONE: EdgeBox = { bottom: 19, left: 43, right: 43, top: 0 };
const edges = (rect: Rect) => ({
  bottom: rect.y + rect.height,
  left: rect.x,
  right: rect.x + rect.width,
  top: rect.y,
});

describe("viewScale and logicalView", () => {
  it.each([
    [844, 390, 1.0833, 779.08, 360],
    [1280, 720, 1.7778, 720, 405],
    // A screen wider than 2:1 widens the logical view instead.
    [1600, 600, 1.6667, 960, 360],
  ])("at %sx%s is s %s and a %sx%s logical view", (width, height, s, viewWidth, viewHeight) => {
    const css = { height, width };
    expect(viewScale(LANDSCAPE, css)).toBeCloseTo(s, 4);
    expect(logicalView(LANDSCAPE, css).width).toBeCloseTo(viewWidth, 2);
    expect(logicalView(LANDSCAPE, css).height).toBeCloseTo(viewHeight, 2);
  });

  it("is renderFit's fit", () => {
    const css = NOTCHED_PHONE.landscape.css;
    expect(renderFit(LANDSCAPE, 2, css).fit).toBe(viewScale(LANDSCAPE, css));
  });

  it("gives the base view exactly at the base aspect", () => {
    const [base] = layoutViews("landscape", LANDSCAPE);
    expect(viewScale(LANDSCAPE, base.css)).toBe(1);
    expect(logicalView(LANDSCAPE, base.css)).toEqual(LANDSCAPE);
  });
});

describe("safeInsets", () => {
  it("reads CSS pixel insets as logical pixels at s", () => {
    expect(safeInsets(1.0833, { bottom: 21, left: 47, right: 47, top: 0 })).toEqual({
      bottom: 21 / 1.0833,
      left: 47 / 1.0833,
      right: 47 / 1.0833,
      top: 0,
    });
  });
});

describe("edgeOffsets", () => {
  it.each<[EdgeBox, EdgeBox]>([
    [NOTCHED_PHONE.landscape.insets, NOTCHED_PHONE.landscape.insets],
    [NOTCHED_PHONE.portrait.insets, NOTCHED_PHONE.portrait.insets],
    // A one-sided cutout moves both sides in alike, whichever side it is on.
    [
      { bottom: 3, left: 0, right: 47, top: 5 },
      { bottom: 3, left: 47, right: 47, top: 5 },
    ],
    [
      { bottom: 3, left: 47, right: 0, top: 5 },
      { bottom: 3, left: 47, right: 47, top: 5 },
    ],
  ])("clears %o as %o", (insets, offsets) => {
    expect(edgeOffsets(insets)).toEqual(offsets);
  });
});

describe("safeRect", () => {
  it("moves each edge in by the larger of the margin and the inset", () => {
    expect(safeRect(NO_INSETS, 8, LANDSCAPE)).toEqual({ height: 344, width: 704, x: 8, y: 8 });
    expect(safeRect(PHONE, 8, LANDSCAPE)).toEqual({ height: 333, width: 634, x: 43, y: 8 });
    expect(safeRect(PHONE, 16, LANDSCAPE)).toEqual({ height: 325, width: 634, x: 43, y: 16 });
    expect(safeRect(PHONE, 0, LANDSCAPE)).toEqual({ height: 341, width: 634, x: 43, y: 0 });
  });
});

describe("placeArea and playView", () => {
  it("centres the base view on both axes on whole pixels", () => {
    expect(
      playView(CENTRED, NO_INSETS, logicalView(LANDSCAPE, { height: 390, width: 844 })),
    ).toEqual({
      height: 360,
      width: 720,
      x: 29,
      y: 0,
    });
    expect(playView(CENTRED, NO_INSETS, { height: 405, width: 720 })).toEqual({
      height: 360,
      width: 720,
      x: 0,
      y: 22,
    });
    // A phone frame turned from portrait: 744x396 CSS is 720x383.23, bands 11 and 12.23.
    const turned = logicalView(LANDSCAPE, { height: 396, width: 744 });
    expect(playView(CENTRED, NO_INSETS, turned)).toEqual({ height: 360, width: 720, x: 0, y: 11 });
    expect(turned.height - 360 - playView(CENTRED, NO_INSETS, turned).y).toBeCloseTo(12.23, 2);
  });

  it("puts a top-aligned base view at the top, its extra height a band below, centred across", () => {
    const top: PlayArea = { align: "top", base: LANDSCAPE };
    expect(playView(top, NO_INSETS, { height: 405, width: 720 })).toEqual({
      height: 360,
      width: 720,
      x: 0,
      y: 0,
    });
    expect(playView(top, NO_INSETS, { height: 405, width: 781 })).toEqual({
      height: 360,
      width: 720,
      x: 30,
      y: 0,
    });
  });

  it("puts a safe-top base view on the top inset rounded up, inside the view", () => {
    // Archie's 360x560 portrait view on the reference phone: s 1.11667, a 360x782.69 logical
    // view and a 55.52 top inset, so the game area's top is 56.
    const archie: PlayArea = { align: "safeTop", base: PORTRAIT };
    const phone = NOTCHED_PHONE.portrait;
    const s = viewScale(PORTRAIT, phone.css);
    const view = logicalView(PORTRAIT, phone.css);
    const insets = safeInsets(s, phone.insets);
    expect(s).toBeCloseTo(1.11667, 5);
    expect(view.height).toBeCloseTo(782.69, 2);
    expect(insets.top).toBeCloseTo(55.52, 2);
    expect(playView(archie, insets, view)).toEqual({ height: 560, width: 360, x: 0, y: 56 });
    expect(playView(archie, NO_INSETS, view)).toEqual({ height: 560, width: 360, x: 0, y: 0 });
    // A whole inset stays put, and no inset moves the area past the view's bottom.
    expect(playView(archie, { ...NO_INSETS, top: 56 }, view).y).toBe(56);
    expect(playView(archie, insets, { height: 600, width: 360 }).y).toBe(40);
    expect(playView(archie, insets, PORTRAIT).y).toBe(0);
  });

  it.each([
    [2, 390, 844],
    [3, 390, 844],
    [2.625, 390, 866],
    [2, 768, 1024],
  ])("is topCentredViewport at r %s in a %sx%s area", (r, height, width) => {
    const fit = renderFit(LANDSCAPE, r, { height, width });
    expect(placeArea("top", fit.backing, fit.view)).toEqual(topCentredViewport(fit));
  });
});

describe("safeGameArea", () => {
  it("clamps the game area by the edge offsets and the margin, from its corner", () => {
    const context = { ...CENTRED, margin: 0 };
    expect(safeGameArea(context, NO_INSETS, LANDSCAPE)).toEqual({
      height: 360,
      width: 720,
      x: 0,
      y: 0,
    });
    expect(edges(safeGameArea(context, PHONE, LANDSCAPE))).toEqual({
      bottom: 341,
      left: 43,
      right: 677,
      top: 0,
    });
    const phone = safeGameArea(context, PHONE, logicalView(LANDSCAPE, { height: 390, width: 844 }));
    expect(phone.x).toBe(14);
    expect(phone.width).toBeCloseTo(693.08, 2);
    // A one-sided cutout clears both sides.
    expect(safeGameArea(context, { ...PHONE, right: 0 }, LANDSCAPE)).toEqual(
      safeGameArea(context, PHONE, LANDSCAPE),
    );
  });

  it("keeps a safe-top game area whole below the top inset", () => {
    const phone = NOTCHED_PHONE.portrait;
    const s = viewScale(PORTRAIT, phone.css);
    expect(
      safeGameArea(
        { align: "safeTop", base: PORTRAIT, margin: 0 },
        safeInsets(s, phone.insets),
        logicalView(PORTRAIT, phone.css),
      ),
    ).toEqual({ height: 560, width: 360, x: 0, y: 0 });
  });
});

describe("hudRect", () => {
  const phoneView = logicalView(LANDSCAPE, { height: 390, width: 844 });
  const context = { ...CENTRED, edge: 12 };

  it.each<[number, number, EdgeBox, { left: number; right: number; top: number }]>([
    [844, 390, { bottom: 0, left: 43, right: 43, top: 0 }, { left: 43, right: 735, top: 12 }],
    // A one-sided notch clears both sides by its inset, whichever side it is on.
    [844, 390, { bottom: 0, left: 47, right: 0, top: 0 }, { left: 47, right: 731, top: 12 }],
    [844, 390, { bottom: 0, left: 0, right: 47, top: 0 }, { left: 47, right: 731, top: 12 }],
    [1280, 720, NO_INSETS, { left: 12, right: 708, top: 34 }],
  ])("at %ix%i with insets %o has the edges %o", (width, height, insets, expected) => {
    const rect = edges(hudRect(context, insets, logicalView(LANDSCAPE, { height, width })));
    expect(rect.left).toBeCloseTo(expected.left, 2);
    expect(rect.right).toBeCloseTo(expected.right, 2);
    expect(rect.top).toBe(expected.top);
  });

  it("keeps the HUD edge in from the game area without insets", () => {
    expect(hudRect(context, NO_INSETS, phoneView)).toEqual({
      height: 336,
      width: 696,
      x: 41,
      y: 12,
    });
  });

  // The reference phone in each orientation, each base view placed both ways.
  it.each<[string, PlayArea, readonly [Rect, Rect]]>([
    [
      "landscape, centred",
      CENTRED,
      [
        { height: 336, width: 696, x: 12, y: 12 },
        { height: 329, width: 670, x: 56, y: 12 },
      ],
    ],
    [
      "landscape, top",
      { align: "top", base: LANDSCAPE },
      [
        { height: 336, width: 696, x: 12, y: 12 },
        { height: 329, width: 670, x: 56, y: 12 },
      ],
    ],
    [
      "portrait, centred",
      { align: "centre", base: PORTRAIT },
      [
        { height: 536, width: 336, x: 12, y: 12 },
        { height: 536, width: 336, x: 12, y: 123 },
      ],
    ],
    [
      "portrait, top",
      { align: "top", base: PORTRAIT },
      [
        { height: 536, width: 336, x: 12, y: 12 },
        { height: 492, width: 336, x: 12, y: 56 },
      ],
    ],
    [
      "portrait, safe top",
      { align: "safeTop", base: PORTRAIT },
      [
        { height: 536, width: 336, x: 12, y: 12 },
        { height: 536, width: 336, x: 12, y: 68 },
      ],
    ],
  ])("on the base view and the notched phone, %s", (_, area, expected) => {
    const orientation = area.base === PORTRAIT ? "portrait" : "landscape";
    const rects = layoutViews(orientation, area.base).map((view) => {
      const s = viewScale(area.base, view.css);
      return hudRect(
        { ...area, edge: 12 },
        safeInsets(s, view.insets),
        logicalView(area.base, view.css),
      );
    });
    expect(rects).toEqual(expected);
  });

  it("does not move when a one-sided inset changes sides", () => {
    const view = logicalView(LANDSCAPE, NOTCHED_PHONE.landscape.css);
    const left = hudRect(context, { bottom: 0, left: 62, right: 34, top: 0 }, view);
    expect(hudRect(context, { bottom: 0, left: 34, right: 62, top: 0 }, view)).toEqual(left);
    expect(hudRect(context, { bottom: 0, left: 62, right: 62, top: 0 }, view)).toEqual(left);
  });
});
