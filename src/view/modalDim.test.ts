import { expect, it } from "vitest";

import { remapRgb } from "../rgba.ts";
import { MODAL_RASTER_DIM, modalDimmer, rectWithout, uncoveredParts } from "./modalDim.ts";

it("dims modal pixels through palette ramps without changing transparency or inventing colours", () => {
  const ramp = new Map([
    [0xffffff, 0xcccccc],
    [0xcccccc, 0x888888],
    [0x888888, 0x444444],
    [0x444444, 0x111111],
    [0x111111, 0x111111],
  ]);
  const pixels = new Uint8ClampedArray([0xfe, 0xfe, 0xfe, 128, 0x11, 0x11, 0x11, 255]);
  remapRgb(modalDimmer(ramp), pixels);
  expect([...pixels]).toEqual([0x44, 0x44, 0x44, 128, 0x11, 0x11, 0x11, 255]);
});

it("dims raster paint by the fallback alpha, as a layer or a brightness filter alike", () => {
  expect(MODAL_RASTER_DIM).toEqual({ alpha: 0.72, brightness: 1 - 0.72, colour: 0 });
  // Black at alpha over a channel leaves channel x (1 - alpha), which brightness multiplies by.
  const channel = 200;
  expect(channel * (1 - MODAL_RASTER_DIM.alpha)).toBe(channel * MODAL_RASTER_DIM.brightness);
});

it("splits a rect around what covers it, and keeps it whole where nothing does", () => {
  const rect = { height: 100, width: 100, x: 0, y: 0 };
  expect(rectWithout({ height: 20, width: 20, x: 40, y: 40 }, rect)).toEqual([
    { height: 40, width: 100, x: 0, y: 0 },
    { height: 40, width: 100, x: 0, y: 60 },
    { height: 20, width: 40, x: 0, y: 40 },
    { height: 20, width: 40, x: 60, y: 40 },
  ]);
  expect(rectWithout({ height: 10, width: 10, x: 100, y: 0 }, rect)).toEqual([rect]);
  expect(rectWithout({ height: 200, width: 200, x: -50, y: -50 }, rect)).toEqual([]);
});

it("lets each dim in front own its overlap, so every pixel darkens once", () => {
  const back = { height: 100, width: 100, x: 0, y: 0 };
  const middle = { height: 50, width: 100, x: 0, y: 50 };
  const front = { height: 100, width: 50, x: 0, y: 0 };
  expect(uncoveredParts([back, middle, front])).toEqual([
    [{ height: 50, width: 50, x: 50, y: 0 }],
    [{ height: 50, width: 50, x: 50, y: 50 }],
    [front],
  ]);
});
