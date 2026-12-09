import { describe, expect, it } from "vitest";

import { artPixel, deviceGrid, nineSliceParts, slicePartBackground } from "./nineSlice.ts";

const origin = { x: 0, y: 0 };

describe("deviceGrid", () => {
  it("takes whole device pixels per art pixel and snaps from the device column nearest the corner", () => {
    expect(artPixel({ dpr: 2.625, origin, unit: 1 })).toBe(2);
    expect(artPixel({ dpr: 0.5, origin, unit: 1 })).toBe(1);
    // 0.29 x 100 is 28.999999999999996, which still takes 29.
    expect(artPixel({ dpr: 100, origin, unit: 0.29 })).toBe(29);
    const grid = deviceGrid({ dpr: 2, origin: { x: 0.3, y: 0 }, unit: 1.5 });
    expect(grid.pixel).toBe(3);
    // (0.3 + 10 x 1.5) x 2 = 30.6, less the corner's device column 1, is 29.6: 10 art pixels.
    expect(grid.x(10)).toBe(30);
    expect(grid.y(10)).toBe(30);
  });
});

describe("nineSliceParts", () => {
  const grid = deviceGrid({ dpr: 2, origin, unit: 1 });

  it("cuts whole-art-pixel corners and edges round a stretched middle", () => {
    const parts = nineSliceParts(
      grid,
      { height: 40, width: 100 },
      { height: 12, width: 12 },
      { bottom: 4, left: 4, right: 4, top: 4 },
    );
    expect(parts).toHaveLength(9);
    expect(parts[0]).toEqual({
      box: { height: 8, left: 0, top: 0, width: 8 },
      from: { height: 4, width: 4, x: 0, y: 0 },
    });
    expect(parts[4]).toEqual({
      box: { height: 24, left: 8, top: 8, width: 84 },
      from: { height: 4, width: 4, x: 4, y: 4 },
    });
    expect(parts[8]).toEqual({
      box: { height: 8, left: 92, top: 32, width: 8 },
      from: { height: 4, width: 4, x: 8, y: 8 },
    });
  });

  it("gives each edge its own width, and leaves out sides with no art or room", () => {
    const header = nineSliceParts(
      grid,
      { height: 100, width: 60 },
      { height: 32, width: 24 },
      { bottom: 3, left: 3, right: 3, top: 24 },
    );
    expect(header.map(({ box }) => box.height)).toEqual([48, 48, 48, 46, 46, 46, 6, 6, 6]);
    expect(header.map(({ box }) => box.width).slice(0, 3)).toEqual([6, 48, 6]);
    expect(
      nineSliceParts(
        grid,
        { height: 40, width: 8 },
        { height: 9, width: 8 },
        {
          bottom: 3,
          left: 0,
          right: 0,
          top: 3,
        },
      ),
    ).toHaveLength(3);
    // A box smaller than its edges keeps the near edge and cuts the far one short.
    expect(
      nineSliceParts(
        grid,
        { height: 10, width: 10 },
        { height: 12, width: 12 },
        {
          bottom: 4,
          left: 4,
          right: 4,
          top: 4,
        },
      ).map(({ box }) => box),
    ).toEqual([
      { height: 8, left: 0, top: 0, width: 8 },
      { height: 8, left: 8, top: 0, width: 2 },
      { height: 2, left: 0, top: 8, width: 8 },
      { height: 2, left: 8, top: 8, width: 2 },
    ]);
  });

  it("projects a thick cap onto the layout's grid row", () => {
    const fractional = deviceGrid({ dpr: 2.625, origin, unit: 1 });
    const rect = { height: 85, width: 348, x: 6, y: 155 };
    const frame = { height: 32, width: 24 };
    const slices = { bottom: 3, left: 3, right: 3, top: 24 };
    const box = { height: 224, width: 914 };
    const art = nineSliceParts(fractional, box, frame, slices);
    const layout = nineSliceParts(fractional, box, frame, slices, rect);
    expect(art[0]!.box.height).toBe(48);
    // 179 x 2.625 / 2 rounds to 235 art pixels and 155 x 2.625 / 2 to 203: 32 art pixels.
    expect(layout[0]!.box.height).toBe(fractional.y(179) - fractional.y(155));
    expect(layout[0]!.box.height).toBe(64);
    expect(layout[0]!.from).toEqual(art[0]!.from);
    expect(layout[3]!.box.top).toBe(64);
  });
});

describe("slicePartBackground", () => {
  it("scales the sheet by the part's stretch and shifts it to the part's art", () => {
    expect(
      slicePartBackground(
        { frame: { x: 10, y: 20 }, sheet: { height: 32, width: 64 } },
        {
          box: { height: 24, left: 8, top: 8, width: 84 },
          from: { height: 4, width: 4, x: 4, y: 4 },
        },
      ),
    ).toEqual({ position: "-294px -144px", size: "1344px 192px" });
  });
});
