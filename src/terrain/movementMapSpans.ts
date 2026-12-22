// A movement map build's input checks and its ground spans. Not a package export: `movementMap`
// uses it.
import { overlapsWithin, type Rect } from "../rect.ts";
import type { MapArea, MapBuildOptions, MapJumpScript, MovementProfile } from "./movementMap.ts";
import { supportOf, union } from "./movementMapGeometry.ts";
import type { TraversalCommand } from "./traversal.ts";
import { requireValid } from "./traversalStep.ts";

// Move -1, 0 and +1 with jump held, plus the apex air-stop for each direction.
export const DEFAULT_JUMP_SCRIPTS: readonly MapJumpScript[] = [
  { hold: { jump: true, move: -1 } },
  { hold: { jump: true, move: 0 } },
  { hold: { jump: true, move: 1 } },
  { afterApex: { jump: true, move: 0 }, hold: { jump: true, move: -1 } },
  { afterApex: { jump: true, move: 0 }, hold: { jump: true, move: 1 } },
];

function finite(...values: number[]): boolean {
  return values.every(Number.isFinite);
}

export function validateBuild<Id>(
  options: MapBuildOptions<Id>,
  profile: MovementProfile,
  area: MapArea<Id>,
): void {
  const { body, climb } = profile;
  const { window } = options;
  const positive = (v: number) => Number.isFinite(v) && v > 0;
  const nonNegative = (v: number) => Number.isFinite(v) && v >= 0;
  const count = (v: number) => Number.isSafeInteger(v) && v >= 1;
  const scripts = options.jumps ?? DEFAULT_JUMP_SCRIPTS;
  const command = (c: TraversalCommand) =>
    [-1, 0, 1].includes(c.move) && typeof c.jump === "boolean";
  const validScript = (s: MapJumpScript) =>
    (s.lead ?? []).every(command) &&
    command(s.hold) &&
    (s.afterApex === undefined || command(s.afterApex)) &&
    (s.jumpSpeed === undefined || nonNegative(s.jumpSpeed)) &&
    (s.lead?.[0] ?? s.hold).jump;
  const invalidScript = () => {
    const index = scripts.findIndex((s) => !validScript(s));
    return index >= 0 && `options.jumps[${index}]`;
  };
  requireValid(
    "Invalid movement map options or profile",
    (!positive(options.dtSeconds) && "options.dtSeconds") ||
      (!nonNegative(options.epsilon) && "options.epsilon") ||
      (!positive(options.launchStride) && "options.launchStride") ||
      (!count(options.horizonSteps) && "options.horizonSteps") ||
      (!count(options.maxCollisionSteps) && "options.maxCollisionSteps") ||
      (!positive(body.width) && "profile.body.width") ||
      (!positive(body.height) && "profile.body.height") ||
      (!finite(body.offset.x, body.offset.y) && "profile.body.offset") ||
      (!positive(profile.gravity) && "profile.gravity") ||
      (!positive(profile.maxFallSpeed) && "profile.maxFallSpeed") ||
      (!nonNegative(profile.walkSpeed) && "profile.walkSpeed") ||
      (!nonNegative(profile.jumpSpeed) && "profile.jumpSpeed") ||
      (climb !== undefined &&
        (!nonNegative(climb.height) || !positive(climb.speed)) &&
        "profile.climb") ||
      (!finite(area.bounds.x, area.bounds.y, area.bounds.width, area.bounds.height) &&
        "area.bounds") ||
      (window !== undefined &&
        (!finite(window.x, window.y) ||
          !nonNegative(window.width) ||
          !nonNegative(window.height)) &&
        "options.window") ||
      invalidScript(),
  );
  const ids = new Set<Id>();
  for (const [index, c] of area.colliders.entries()) {
    const { after: a, before: b } = c;
    if (
      ids.has(c.supportId) ||
      c.segments !== undefined ||
      a.x !== b.x ||
      a.y !== b.y ||
      a.width !== b.width ||
      a.height !== b.height ||
      !finite(b.x, b.y, b.width, b.height) ||
      b.width <= 0 ||
      b.height <= 0
    ) {
      throw new RangeError(
        `Movement map colliders must be static with unique support ids: area.colliders[${index}]`,
      );
    }
    ids.add(c.supportId);
  }
}

export interface Span<Id> {
  readonly y: number;
  readonly left: number;
  readonly right: number;
  readonly supportId: Id;
}

export function spans<Id>(
  options: MapBuildOptions<Id>,
  profile: MovementProfile,
  area: MapArea<Id>,
  rise: number,
): Span<Id>[] {
  const e = options.epsilon;
  const { height: h, width: w } = profile.body;
  const { bounds, colliders } = area;
  const solids = colliders.filter((c) => c.kind === "solid").map((c) => c.before);
  const hitbox = (x: number, y: number): Rect => ({ height: h, width: w, x, y: y - h });
  const levels: number[] = [];
  for (const top of colliders.map((c) => c.before.y).sort((a, b) => a - b)) {
    if (levels.length === 0 || top - levels[levels.length - 1]! > e) {
      levels.push(top);
    }
  }
  const result: Span<Id>[] = [];
  const low = bounds.x;
  const high = bounds.x + bounds.width - w;
  for (const y of levels) {
    const supports = colliders.filter((c) => Math.abs(c.before.y - y) <= e);
    const near = solids.filter((s) => s.y < y - e && s.y + s.height > y - h - rise + e);
    const marks = new Set([low, high]);
    for (const { before: s } of supports) {
      [s.x, s.x - w, s.x + s.width - w, s.x + s.width].forEach((m) => marks.add(m));
    }
    for (const s of near) {
      marks.add(s.x - w);
      marks.add(s.x + s.width);
    }
    const points = [...marks].filter((m) => m >= low && m <= high).sort((a, b) => a - b);
    const stand = (x: number): string | undefined => {
      const box = hitbox(x, y);
      if (
        box.x < bounds.x - e ||
        box.y < bounds.y - e ||
        box.x + w > bounds.x + bounds.width + e ||
        box.y + h > bounds.y + bounds.height + e ||
        solids.some((s) => overlapsWithin(e, box, s))
      ) {
        return undefined;
      }
      const support = supportOf(e, supports, box);
      if (!support) {
        return undefined;
      }
      let ceiling = -Infinity;
      for (const s of near) {
        const bottom = s.y + s.height;
        if (bottom <= box.y + e && s.x < box.x + w - e && s.x + s.width > box.x + e) {
          ceiling = Math.max(ceiling, bottom);
        }
      }
      return `${colliders.indexOf(support)}|${ceiling}`;
    };
    const runs: { left: number; right: number; key: string }[] = [];
    let run: { left: number; right: number; key: string } | undefined;
    const visit = (key: string | undefined, left: number, right: number) => {
      if (key !== undefined && run?.key === key) {
        run.right = right;
        return;
      }
      if (run) {
        runs.push(run);
      }
      run = key === undefined ? undefined : { key, left, right };
    };
    points.forEach((p, i) => {
      visit(stand(p), p, p);
      const next = points[i + 1];
      if (next !== undefined) {
        visit(stand((p + next) / 2), p, next);
      }
    });
    visit(undefined, 0, 0);
    const stride = profile.walkSpeed * options.dtSeconds;
    for (const r of runs) {
      const supportId = colliders[Number(r.key.split("|")[0])]!.supportId;
      const samples: number[] = [];
      if (stride > 0) {
        for (let x = r.left; x < r.right - e; x += stride) {
          samples.push(x);
        }
      } else {
        samples.push(r.left);
      }
      samples.push(r.right);
      let start: number | undefined;
      let previous = r.left;
      const close = () => {
        if (start !== undefined) {
          result.push({ left: start, right: previous, supportId, y });
        }
      };
      for (const x of samples) {
        if (area.blocked(hitbox(x, y))) {
          close();
          start = undefined;
        } else if (start !== undefined && area.blocked(union(hitbox(previous, y), hitbox(x, y)))) {
          close();
          start = x;
        } else {
          start ??= x;
        }
        previous = x;
      }
      close();
    }
  }
  return result.sort((a, b) => a.y - b.y || a.left - b.left || a.right - b.right);
}
