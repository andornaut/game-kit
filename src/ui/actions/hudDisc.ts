import type { Point, Rect } from "../../rect.ts";
import type { ActionProjection } from "./actionGroup.ts";

// HUD discs: round icon buttons whose face is the layout box, laid out and given press areas by
// an action group (one disc alone is a group of one). A state changes only the face's fill and the
// icon's colour, so the disc's face and press geometry never change. The icon is the game's SVG or
// art in an icon box; its ink, the box less its side bearings, is centred on the face. Every
// length is a whole game unit, and the odd unit of a centring goes right or below.

// A size token: the face's side and the icon box's side.
export interface HudDiscSize {
  readonly face: number;
  readonly icon: number;
}

// The icon box's transparent margins on each side, from the game's art data.
export interface IconBearings {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

export const NO_BEARINGS: IconBearings = { bottom: 0, left: 0, right: 0, top: 0 };

export interface HudDiscContext {
  // The face's top-left corner, in whole units; (0, 0) by default.
  readonly origin?: Point;
  // Maps edges to the caller's space, as for arrangeActions.
  readonly project?: ActionProjection;
}

export interface HudDiscGeometry {
  readonly face: Rect;
  readonly icon: Rect;
}

function whole(name: string, value: number, least: number): void {
  if (!Number.isInteger(value) || value < least) {
    throw new RangeError(`${name} must be a whole number of units, at least ${least}`);
  }
}

// Validates a size token. Throws RangeError on a face or icon that is not a whole positive unit.
export function checkHudDiscSize(size: HudDiscSize): void {
  whole("face", size.face, 1);
  whole("icon", size.icon, 1);
}

// The icon box's place relative to the face's corner, its ink centred on the face with the odd
// unit right or below. Throws RangeError on invalid sizes or bearings that leave no ink.
export function hudDiscIconOffset(size: HudDiscSize, bearings: IconBearings = NO_BEARINGS): Point {
  checkHudDiscSize(size);
  for (const side of ["bottom", "left", "right", "top"] as const) {
    whole(`bearings.${side}`, bearings[side], 0);
  }
  const inkWidth = size.icon - bearings.left - bearings.right;
  const inkHeight = size.icon - bearings.top - bearings.bottom;
  if (inkWidth < 1 || inkHeight < 1) {
    throw new RangeError("Icon bearings leave no ink");
  }
  return {
    x: Math.floor((size.face - inkWidth) / 2) - bearings.left,
    y: Math.floor((size.face - inkHeight) / 2) - bearings.top,
  };
}

// The disc's face and icon box in the caller's space.
export function hudDiscGeometry(
  context: HudDiscContext,
  size: HudDiscSize,
  bearings: IconBearings = NO_BEARINGS,
): HudDiscGeometry {
  const { origin = { x: 0, y: 0 }, project = { x: (edge) => edge, y: (edge) => edge } } = context;
  whole("origin.x", origin.x, Number.MIN_SAFE_INTEGER);
  whole("origin.y", origin.y, Number.MIN_SAFE_INTEGER);
  const offset = hudDiscIconOffset(size, bearings);
  const place = (x: number, y: number, side: number): Rect => {
    const left = project.x(x);
    const top = project.y(y);
    const right = project.x(x + side);
    const bottom = project.y(y + side);
    for (const edge of [left, top, right, bottom]) {
      if (!Number.isInteger(edge)) {
        throw new RangeError("A projection must map edges to whole numbers");
      }
    }
    if (right < left || bottom < top) {
      throw new RangeError("A projection must keep edges in order");
    }
    return { height: bottom - top, width: right - left, x: left, y: top };
  };
  return {
    face: place(origin.x, origin.y, size.face),
    icon: place(origin.x + offset.x, origin.y + offset.y, size.icon),
  };
}

// The press area of a disc the game places itself, outside an action group: how far it reaches
// past the face on each side, in base px at --ui-unit, a rectangle by default. With round it is
// the ellipse inscribed in that rectangle (a circle where the rectangle is square), drawn as a
// polygon of HUD_DISC_ROUND_SIDES sides with its corners on the ellipse. With awayFrom, a
// neighbouring control's centre in base px from the face's centre, it is cut along the line midway
// between the two centres, keeping the disc's side, so a diagonal pair's areas meet without
// overlapping. The face itself always presses.
export interface HudDiscHitArea {
  readonly awayFrom?: Point;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly round?: boolean;
  readonly top: number;
}

// A round press area's sides: its corners lie on the ellipse, at most 0.06 base px inside it on a
// 100 base px radius.
export const HUD_DISC_ROUND_SIDES = 96;

const HIT_SIDES = ["top", "right", "bottom", "left"] as const;

// Validates area for a disc of size. Throws RangeError on a side that is not finite and
// nonnegative, a round that is not a boolean, or an awayFrom that is not finite, is the face's
// centre or is so near that the cut would cross the face.
export function checkHudDiscHitArea(size: HudDiscSize, area: HudDiscHitArea): void {
  checkHudDiscSize(size);
  for (const side of HIT_SIDES) {
    const length = area[side];
    if (!(Number.isFinite(length) && length >= 0)) {
      throw new RangeError(`The hit area's ${side} must be finite and nonnegative`);
    }
  }
  if (area.round !== undefined && typeof area.round !== "boolean") {
    throw new RangeError("The hit area's round must be a boolean");
  }
  const { awayFrom } = area;
  if (awayFrom === undefined) {
    return;
  }
  const { x, y } = awayFrom;
  if (!(Number.isFinite(x) && Number.isFinite(y)) || (x === 0 && y === 0)) {
    throw new RangeError("The hit area's awayFrom must be a finite point off the face's centre");
  }
  // The face's farthest corner toward awayFrom stays on the disc's side of the cut.
  if ((Math.abs(x) + Math.abs(y)) * size.face > x * x + y * y) {
    throw new RangeError("The hit area's cut must clear the face");
  }
}

// The outline of the press area of a disc of size with area, in base px from the face's centre,
// its corners in order clockwise on screen: the rectangle or its ellipse, less the far side of
// the cut. hudDisc.css clips the press area to it. Undefined for a plain rectangle, which needs
// no clip. Throws as checkHudDiscHitArea.
export function hudDiscHitOutline(
  size: HudDiscSize,
  area: HudDiscHitArea,
): readonly Point[] | undefined {
  checkHudDiscHitArea(size, area);
  const { awayFrom, round } = area;
  if (round !== true && awayFrom === undefined) {
    return undefined;
  }
  const half = size.face / 2;
  const left = -half - area.left;
  const right = half + area.right;
  const top = -half - area.top;
  const bottom = half + area.bottom;
  const outline: Point[] =
    round === true
      ? Array.from({ length: HUD_DISC_ROUND_SIDES }, (_, index) => {
          const angle = (2 * Math.PI * index) / HUD_DISC_ROUND_SIDES;
          return {
            x: (left + right) / 2 + ((right - left) / 2) * Math.cos(angle),
            y: (top + bottom) / 2 + ((bottom - top) / 2) * Math.sin(angle),
          };
        })
      : [
          { x: left, y: top },
          { x: right, y: top },
          { x: right, y: bottom },
          { x: left, y: bottom },
        ];
  if (awayFrom === undefined) {
    return outline;
  }
  // Nonnegative on the disc's side of the line midway to awayFrom.
  const reach = (awayFrom.x ** 2 + awayFrom.y ** 2) / 2;
  const side = ({ x, y }: Point) => reach - x * awayFrom.x - y * awayFrom.y;
  const cut: Point[] = [];
  outline.forEach((from, index) => {
    const to = outline[(index + 1) % outline.length]!;
    const a = side(from);
    const b = side(to);
    if (a >= 0) {
      cut.push(from);
    }
    if (a >= 0 !== b >= 0) {
      const t = a / (a - b);
      cut.push({ x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y) });
    }
  });
  return cut;
}

// Whether a press at point, in base px from the face's centre, is in the press area of a disc of
// size with area, as the browser's hit test takes it: on the face, or inside hudDiscHitOutline's
// shape (the rectangle where it has none). Throws as checkHudDiscHitArea.
export function hudDiscHitAreaContains(
  size: HudDiscSize,
  area: HudDiscHitArea,
  point: Point,
): boolean {
  const outline = hudDiscHitOutline(size, area);
  const half = size.face / 2;
  const { x, y } = point;
  if (Math.abs(x) <= half && Math.abs(y) <= half) {
    return true;
  }
  if (
    x < -half - area.left ||
    x > half + area.right ||
    y < -half - area.top ||
    y > half + area.bottom
  ) {
    return false;
  }
  // Inside a convex outline turning clockwise on screen: on the inner side of every edge.
  return (
    outline === undefined ||
    outline.every((from, index) => {
      const to = outline[(index + 1) % outline.length]!;
      return (to.x - from.x) * (y - from.y) - (to.y - from.y) * (x - from.x) >= 0;
    })
  );
}

// A pressed strip's play (hudDisc.css): how many equal frames it has and how long they play
// before the last holds, from each frame's authored duration in ms in order. The CSS shares the
// time equally, so every frame but the last must last as long as the first, and the strip plays
// for that times the frame count. Throws RangeError on fewer than two frames, a duration that is
// not finite and positive, or uneven durations before the last.
export function pressedStripTiming(durations: readonly number[]): {
  readonly durationMs: number;
  readonly frames: number;
} {
  const [first] = durations;
  if (first === undefined || durations.length < 2) {
    throw new RangeError("A pressed strip needs at least two frames");
  }
  if (!durations.every((duration) => Number.isFinite(duration) && duration > 0)) {
    throw new RangeError("A pressed strip's durations must be finite and positive");
  }
  if (durations.slice(0, -1).some((duration) => duration !== first)) {
    throw new RangeError("A pressed strip's frames before its last must share one duration");
  }
  return { durationMs: first * durations.length, frames: durations.length };
}
