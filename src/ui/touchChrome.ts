import type { Point } from "../rect.ts";
import type { ChromeLayer } from "./vectorChrome.ts";

// The on-screen touch controls' vector drawing in the game's colours: a stick's hollow ring in a
// TOUCH_RING_FRAME frame (an ink ring 5 wide round a colour ring 3 wide), its knob in a
// TOUCH_KNOB_FRAME frame (a colour disc on an ink disc 1 wider) and the move stick's left and right
// chevrons, plus ink-outlined strokes and discs for an action disc's own symbol. Lengths are the
// frame's base pixels. Lit parts take colours.lit, the rest colours.rest. Draw the layers with
// web/ui/dom/layout/vectorChrome createChromeSvg or ui/vectorChrome chromePixel. Steering and
// placement stay the game's.

export const TOUCH_RING_FRAME = 75;
export const TOUCH_KNOB_FRAME = 11;

export interface TouchChromeColours {
  readonly ink: number;
  readonly lit: number;
  readonly rest: number;
}

// A stick's pose: at rest, held, or held pushed left or right (which lights that chevron).
export type TouchStickPose = "held" | "held-left" | "held-right" | "rest";

const CENTRE: Point = { x: TOUCH_RING_FRAME / 2, y: TOUCH_RING_FRAME / 2 };
// The ring's outer ink edge, 1 in from the frame.
export const TOUCH_RING_OUTER_RADIUS = (TOUCH_RING_FRAME - 2) / 2;
const LEFT_CHEVRON: readonly Point[] = [
  { x: 18, y: 34 },
  { x: 13, y: 37.5 },
  { x: 18, y: 41 },
];
const RIGHT_CHEVRON = LEFT_CHEVRON.map(({ x, y }) => ({ x: TOUCH_RING_FRAME - x, y }));

// A stroke along path width wide in colour over an ink stroke 2 wider.
export function inkedStrokeLayers(
  colours: { readonly ink: number },
  colour: number,
  width: number,
  path: readonly Point[],
): ChromeLayer[] {
  return [
    { colour: colours.ink, kind: "stroke", path, width: width + 2 },
    { colour, kind: "stroke", path, width },
  ];
}

// Discs of radius in colour at centres, each on an ink disc 1 wider, every ink disc painted before
// the colour discs so neighbours share one outline.
export function inkedDiscLayers(
  colours: { readonly ink: number },
  colour: number,
  radius: number,
  centres: readonly Point[],
): ChromeLayer[] {
  return [
    ...centres.map((centre): ChromeLayer => ({
      centre,
      colour: colours.ink,
      kind: "disc",
      radius: radius + 1,
    })),
    ...centres.map((centre): ChromeLayer => ({ centre, colour, kind: "disc", radius })),
  ];
}

// The ring in a TOUCH_RING_FRAME frame, its colour ring in colour, grown grow base pixels outward
// (such as 1 on the first frame of a press).
export function touchRingLayers(
  colours: { readonly ink: number },
  options: { readonly colour: number; readonly grow?: number },
): ChromeLayer[] {
  const outer = TOUCH_RING_OUTER_RADIUS + (options.grow ?? 0);
  return [
    { centre: CENTRE, colour: colours.ink, inner: outer - 5, kind: "ring", outer },
    { centre: CENTRE, colour: options.colour, inner: outer - 4, kind: "ring", outer: outer - 1 },
  ];
}

// The knob in a TOUCH_KNOB_FRAME frame, its disc in colour.
export function touchKnobLayers(
  colours: { readonly ink: number },
  options: { readonly colour: number },
): ChromeLayer[] {
  const middle = TOUCH_KNOB_FRAME / 2;
  return inkedDiscLayers(colours, options.colour, middle - 1, [{ x: middle, y: middle }]);
}

// A stick's ring in pose, lit while held without a push, and for a move stick (chevrons) its left
// and right chevrons, each lit while the stick pushes that way.
export function touchStickLayers(
  colours: TouchChromeColours,
  options: { readonly chevrons: boolean; readonly grow?: number },
  pose: TouchStickPose,
): ChromeLayer[] {
  const layers = touchRingLayers(colours, {
    colour: pose === "held" ? colours.lit : colours.rest,
    ...(options.grow === undefined ? {} : { grow: options.grow }),
  });
  if (options.chevrons) {
    const chevron = (lit: boolean, path: readonly Point[]) =>
      inkedStrokeLayers(colours, lit ? colours.lit : colours.rest, 4, path);
    layers.push(...chevron(pose === "held-left", LEFT_CHEVRON));
    layers.push(...chevron(pose === "held-right", RIGHT_CHEVRON));
  }
  return layers;
}
