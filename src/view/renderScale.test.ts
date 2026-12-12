import { describe, expect, it } from "vitest";

import type { Point, Rect } from "../rect.ts";
import {
  canvasSize,
  densityTexels,
  MAX_RENDER_SCALE,
  type RenderFit,
  renderFit,
  renderScale,
  topCentredViewport,
  viewPoint,
  viewShift,
} from "./renderScale.ts";

describe("renderScale", () => {
  it.each([
    [1.5, 1.5],
    [2.625, 2],
    [0, 1],
    [Number.NaN, 1],
  ])("caps a device pixel ratio of %d at %d", (devicePixelRatio, scale) => {
    expect(renderScale(MAX_RENDER_SCALE, devicePixelRatio)).toBe(scale);
  });
});

describe("renderFit", () => {
  it("fits the base by its tighter axis and rounds the backing and view to device pixels", () => {
    // An 844x390 CSS phone area at r 2 holding a 720x360 base: the height binds (390 / 360).
    const fit = 390 / 360;
    expect(renderFit({ height: 360, width: 720 }, 2, { height: 390, width: 844 })).toEqual({
      backing: { height: 780, width: 1688 },
      fit,
      r: 2,
      view: { height: 780, width: 1560 },
      zoom: 2 * fit,
    });
  });

  it("rounds a fractional CSS area's backing to the nearest device pixel", () => {
    const { backing, fit, zoom } = renderFit({ height: 100, width: 100 }, 1.5, {
      height: 50.3,
      width: 200.5,
    });
    expect([backing, fit, zoom]).toEqual([
      { height: 75, width: 301 },
      50.3 / 100,
      1.5 * (50.3 / 100),
    ]);
  });
});

describe("densityTexels", () => {
  it.each([
    [2.17, 48, 104],
    [1, 0.2, 1],
  ])("gives zoom %d over %d logical pixels %d texels", (zoom, logical, texels) => {
    expect(densityTexels(zoom, logical)).toBe(texels);
  });
});

// Verbatim game copies, the oracles.
// Archie src/ui/worldFit.ts worldViewport, logicalWorldPoint and logicalBackingBounds.
function archieWorldViewport(fit: RenderFit): Rect {
  return {
    height: fit.view.height,
    width: fit.view.width,
    x: Math.floor((fit.backing.width - fit.view.width) / 2),
    y: 0,
  };
}
function archieLogicalWorldPoint(fit: RenderFit, point: Point): Point {
  const view = archieWorldViewport(fit);
  return { x: (point.x - view.x) / fit.zoom, y: (point.y - view.y) / fit.zoom };
}
function archieLogicalBackingBounds(fit: RenderFit): Rect {
  return {
    ...archieLogicalWorldPoint(fit, { x: 0, y: 0 }),
    height: fit.backing.height / fit.zoom,
    width: fit.backing.width / fit.zoom,
  };
}
// Chibi src/ui/layout/playView.ts playView, canvasSize and viewShift.
function chibiPlayView(fit: RenderFit): Rect {
  return {
    height: fit.view.height,
    width: fit.view.width,
    x: Math.floor((fit.backing.width - fit.view.width) / 2),
    y: 0,
  };
}
function chibiCanvasSize(fit: RenderFit): { height: number; width: number } {
  return { height: fit.backing.height / fit.zoom, width: fit.backing.width / fit.zoom };
}
function chibiViewShift(fit: RenderFit): Point {
  const { x, y } = chibiPlayView(fit);
  return { x: x / fit.zoom, y: y / fit.zoom };
}
// Ada src/ui/layout/core/playView.ts playView and src/game/camera/index.ts playViewport and
// viewShift, with its 720x360 SCREEN.
const ADA_SCREEN = { height: 360, width: 720 };
function adaCentred(span: number, length: number): number {
  return Math.max(0, Math.floor((Math.floor(span + 1e-9) - length) / 2));
}
function adaPlayView(view: { height: number; width: number }): Rect {
  return {
    height: ADA_SCREEN.height,
    width: ADA_SCREEN.width,
    x: adaCentred(view.width, ADA_SCREEN.width),
    y: adaCentred(view.height, ADA_SCREEN.height),
  };
}
function adaPlayViewport(fit: RenderFit): Rect {
  const area = adaPlayView(chibiCanvasSize(fit));
  return {
    height: fit.view.height,
    width: fit.view.width,
    x: Math.round(area.x * fit.zoom),
    y: Math.round(area.y * fit.zoom),
  };
}
function adaViewShift(fit: RenderFit): Point {
  const { x, y } = adaPlayViewport(fit);
  return { x: x / fit.zoom, y: y / fit.zoom };
}

const FITS: readonly RenderFit[] = [
  [1, { height: 360, width: 720 }],
  [2, { height: 390, width: 844 }],
  [3, { height: 375, width: 812 }],
  [2, { height: 768, width: 1024 }],
  [1.5, { height: 411.4, width: 731.3 }],
  [2, { height: 300, width: 721 }],
  [2.75, { height: 412, width: 915 }],
].map(([r, css]) => renderFit(ADA_SCREEN, r as number, css as { height: number; width: number }));

describe("view placement in the backing", () => {
  it("matches Archie's and Chibi's copies bit for bit", () => {
    for (const fit of FITS) {
      expect(topCentredViewport(fit)).toStrictEqual(archieWorldViewport(fit));
      expect(topCentredViewport(fit)).toStrictEqual(chibiPlayView(fit));
      expect(canvasSize(fit)).toStrictEqual(chibiCanvasSize(fit));
      expect(viewShift(fit)).toStrictEqual(chibiViewShift(fit));
      const bounds = { ...canvasSize(fit), ...viewPoint(fit, { x: 0, y: 0 }) };
      const archie = archieLogicalBackingBounds(fit);
      for (const key of ["height", "width", "x", "y"] as const) {
        expect(Object.is(bounds[key], archie[key])).toBe(true);
      }
    }
  });

  it("maps a canvas point back into the view as Chibi's shifted(shift, point, -1) does", () => {
    for (const fit of FITS) {
      const shift = chibiViewShift(fit);
      for (const point of [
        { x: 0, y: 0 },
        { x: 123.5, y: 77.25 },
      ]) {
        expect(viewPoint(fit, point)).toStrictEqual({ x: point.x - shift.x, y: point.y - shift.y });
        const back = viewShift(fit);
        const there = viewPoint(fit, point);
        expect(there.x + back.x).toBeCloseTo(point.x, 9);
        expect(there.y + back.y).toBeCloseTo(point.y, 9);
      }
      const ada = adaPlayViewport(fit);
      const shifted = viewPoint(fit, { x: 10, y: 20 }, ada);
      expect(shifted).toStrictEqual({ x: 10 - adaViewShift(fit).x, y: 20 - adaViewShift(fit).y });
    }
  });

  it("matches Ada's viewShift given Ada's viewport", () => {
    for (const fit of FITS) {
      expect(viewShift(fit, adaPlayViewport(fit))).toStrictEqual(adaViewShift(fit));
    }
  });

  it("centres the view across with the odd pixel on the right, at the top", () => {
    // The height binds: a 723x360 backing holding the 720x360 view, 3 spare pixels across.
    const wide = renderFit(ADA_SCREEN, 1, { height: 360, width: 723 });
    expect(topCentredViewport(wide)).toEqual({ height: 360, width: 720, x: 1, y: 0 });
    expect(canvasSize(wide)).toEqual({ height: 360, width: 723 });
    expect(viewPoint(wide, { x: 0, y: 0 })).toEqual({ x: -1, y: 0 });
    expect(viewShift(wide)).toEqual({ x: 1, y: 0 });
  });
});
