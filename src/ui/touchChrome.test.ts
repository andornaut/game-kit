import { describe, expect, it } from "vitest";

import {
  inkedDiscLayers,
  inkedStrokeLayers,
  TOUCH_KNOB_FRAME,
  TOUCH_RING_FRAME,
  touchKnobLayers,
  touchRingLayers,
  touchStickLayers,
} from "./touchChrome.ts";
import { chromePixel } from "./vectorChrome.ts";

// Chibi's ink, cream and white.
const COLOURS = { ink: 0x181425, lit: 0xffffff, rest: 0xead4aa };
const CENTRE = { x: 37.5, y: 37.5 };
const LEFT = [
  { x: 18, y: 34 },
  { x: 13, y: 37.5 },
  { x: 18, y: 41 },
];
const RIGHT = [
  { x: 57, y: 34 },
  { x: 62, y: 37.5 },
  { x: 57, y: 41 },
];

describe("touchStickLayers", () => {
  it("draws the move stick's ring and chevrons as Ada and Chibi do", () => {
    expect(touchStickLayers(COLOURS, { chevrons: true }, "held-left")).toEqual([
      { centre: CENTRE, colour: COLOURS.ink, inner: 31.5, kind: "ring", outer: 36.5 },
      { centre: CENTRE, colour: COLOURS.rest, inner: 32.5, kind: "ring", outer: 35.5 },
      { colour: COLOURS.ink, kind: "stroke", path: LEFT, width: 6 },
      { colour: COLOURS.lit, kind: "stroke", path: LEFT, width: 4 },
      { colour: COLOURS.ink, kind: "stroke", path: RIGHT, width: 6 },
      { colour: COLOURS.rest, kind: "stroke", path: RIGHT, width: 4 },
    ]);
  });

  it("lights the ring only while held without a push, and grows it", () => {
    const [ink, ring] = touchStickLayers(COLOURS, { chevrons: false, grow: 1 }, "held");
    expect(ink).toEqual({
      centre: CENTRE,
      colour: COLOURS.ink,
      inner: 32.5,
      kind: "ring",
      outer: 37.5,
    });
    expect(ring).toMatchObject({ colour: COLOURS.lit, inner: 33.5, outer: 36.5 });
    expect(touchStickLayers(COLOURS, { chevrons: false }, "rest")).toHaveLength(2);
  });
});

describe("touch chrome parts", () => {
  it("draws the knob as a colour disc on an ink disc 1 wider, in its frame", () => {
    expect(touchKnobLayers(COLOURS, { colour: COLOURS.lit })).toEqual([
      { centre: { x: 5.5, y: 5.5 }, colour: COLOURS.ink, kind: "disc", radius: 5.5 },
      { centre: { x: 5.5, y: 5.5 }, colour: COLOURS.lit, kind: "disc", radius: 4.5 },
    ]);
    expect(TOUCH_KNOB_FRAME).toBe(11);
  });

  it("paints every ink disc before the colour discs, and outlines strokes in ink", () => {
    const dots = [28.5, 37.5, 46.5].map((x) => ({ x, y: 37.5 }));
    const layers = inkedDiscLayers(COLOURS, COLOURS.rest, 4, dots);
    expect(layers.map((layer) => layer.colour)).toEqual([
      COLOURS.ink,
      COLOURS.ink,
      COLOURS.ink,
      COLOURS.rest,
      COLOURS.rest,
      COLOURS.rest,
    ]);
    expect(inkedStrokeLayers(COLOURS, COLOURS.lit, 3, LEFT).map((layer) => layer)).toEqual([
      { colour: COLOURS.ink, kind: "stroke", path: LEFT, width: 5 },
      { colour: COLOURS.lit, kind: "stroke", path: LEFT, width: 3 },
    ]);
  });

  it("keeps the ring inside its frame, ink outside and colour within", () => {
    const layers = touchRingLayers(COLOURS, { colour: COLOURS.rest });
    expect(chromePixel(1, layers, { x: 0.5, y: 37.5 })[3]).toBe(0);
    expect(chromePixel(1, layers, { x: 1.5, y: 37.5 }).slice(0, 3)).toEqual([0x18, 0x14, 0x25]);
    expect(chromePixel(1, layers, { x: 3.5, y: 37.5 }).slice(0, 3)).toEqual([0xea, 0xd4, 0xaa]);
    expect(TOUCH_RING_FRAME).toBe(75);
  });
});
