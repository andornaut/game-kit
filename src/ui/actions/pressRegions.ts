import type { Rect } from "../../rect.ts";

// Press regions: faces with their press outsets in one space, and the rule that separates
// neighbouring regions' outsets. Private to the action arrangements (actionGroup.ts), which
// re-export the public types.

// How press areas meet between neighbouring actions. clamp: each outset is clamped to its share of
// the space between the faces, so press areas never overlap. nearest: each press area keeps its
// full size and may overlap a neighbour's; a press goes to the action whose face centre is nearest
// (pressedAction). Toward a footer's middle slot both clamp.
export type ActionPressOverlap = "clamp" | "nearest";

export interface ActionOutset {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

// Where the nearer face centre changes between two faces along an axis, in whole units from the
// earlier face's end and held to the space between them. A unit cell [k, k + 1) is the earlier
// face's while its centre k + 1/2 is no nearer the later face's centre, so the cut falls at
// floor(midpoint + 1/2).
export function nearestCut(
  earlier: { start: number; length: number },
  later: { start: number; length: number },
): number {
  const end = earlier.start + earlier.length;
  const centres = earlier.start + earlier.length / 2 + later.start + later.length / 2;
  return Math.min(later.start - end, Math.max(0, Math.floor(centres / 2 + 1 / 2) - end));
}

// The outsets of a face toward each side, before clamping across members. Faces and outsets are
// in the members' one space.
export interface Region {
  readonly face: Rect;
  // What the DOM draws: with nearest overlap, cut where the nearer face changes.
  readonly drawn: { -readonly [S in keyof ActionOutset]: number };
  // The press area's reach.
  readonly press: { -readonly [S in keyof ActionOutset]: number };
  readonly member: number;
}

type Along = "x" | "y";

const SIDES = {
  x: { after: "right", before: "left", length: "width" },
  y: { after: "bottom", before: "top", length: "height" },
} as const;

// The space between two faces along an axis, with the earlier (left or top) first, or undefined
// when their extents meet or cross.
function spaceAlong(
  along: Along,
  a: Region,
  b: Region,
): { earlier: Region; later: Region; space: number } | undefined {
  const { length } = SIDES[along];
  if (a.face[along] + a.face[length] <= b.face[along]) {
    return { earlier: a, later: b, space: b.face[along] - (a.face[along] + a.face[length]) };
  }
  if (b.face[along] + b.face[length] <= a.face[along]) {
    return { earlier: b, later: a, space: a.face[along] - (b.face[along] + b.face[length]) };
  }
  return undefined;
}

// Whether two press areas share any extent across an axis: along x, their vertical extents.
function reachAcross(along: Along, a: Region, b: Region): boolean {
  const across: Along = along === "x" ? "y" : "x";
  const { after, before, length } = SIDES[across];
  const start = (region: Region) => region.face[across] - region.press[before];
  const end = (region: Region) => region.face[across] + region.face[length] + region.press[after];
  return start(a) < end(b) && start(b) < end(a);
}

// Separates the press areas of each pair of regions that pair() admits. A pair separated along
// one axis whose press areas reach each other's extent across it are neighbours along that axis;
// separated along both, along the axis with more space between them, the stacked axis on a tie.
// Clamp gives each its share of the space: the earlier takes the lower half and the later the odd
// unit. Nearest cuts only the drawn outsets, where the nearer face centre changes (the earlier on a
// tie), and keeps the press areas. Bounds come from the press areas as given, so the result does
// not depend on the regions' order. Faces that overlap have no space to share and stay as they
// are.
export function separateRegions(
  mode: ActionPressOverlap,
  pair: (a: Region, b: Region) => boolean,
  regions: readonly Region[],
): void {
  const bounds: { drawn: number; press: number; region: Region; side: keyof ActionOutset }[] = [];
  for (const [index, a] of regions.entries()) {
    for (const b of regions.slice(index + 1)) {
      if (!pair(a, b)) {
        continue;
      }
      const x = spaceAlong("x", a, b);
      const y = spaceAlong("y", a, b);
      const candidates = (
        [
          ["x", x],
          ["y", y],
        ] as const
      ).filter(
        (entry): entry is readonly [Along, NonNullable<typeof x>] =>
          entry[1] !== undefined && reachAcross(entry[0], a, b),
      );
      if (candidates.length === 0) {
        continue;
      }
      const [along, apart] =
        candidates.length === 1 || candidates[1]![1].space >= candidates[0]![1].space
          ? candidates[candidates.length - 1]!
          : candidates[0]!;
      const { earlier, later, space } = apart;
      const { after, before, length } = SIDES[along];
      const share = Math.floor(space / 2);
      const cut =
        mode === "nearest"
          ? nearestCut(
              { length: earlier.face[length], start: earlier.face[along] },
              { length: later.face[length], start: later.face[along] },
            )
          : share;
      bounds.push(
        {
          drawn: cut,
          press: mode === "nearest" ? Infinity : share,
          region: earlier,
          side: after,
        },
        {
          drawn: space - cut,
          press: mode === "nearest" ? Infinity : space - share,
          region: later,
          side: before,
        },
      );
    }
  }
  for (const { drawn, press, region, side } of bounds) {
    region.drawn[side] = Math.min(region.drawn[side], drawn);
    region.press[side] = Math.min(region.press[side], press);
  }
}
