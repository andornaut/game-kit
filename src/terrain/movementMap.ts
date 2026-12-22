import { insideWithin, overlapsWithin, type Point, type Rect } from "../rect.ts";
import { colliderIndex, supportOf, union, union3 } from "./movementMapGeometry.ts";
import { commandCode } from "./movementMapQuery.ts";
import { DEFAULT_JUMP_SCRIPTS, type Span, spans, validateBuild } from "./movementMapSpans.ts";
import {
  stepTraversal,
  type TraversalCollider,
  type TraversalCommand,
  type TraversalContext,
  type TraversalInput,
  type TraversalProfile,
  type TraversalState,
  type TraversalStepResult,
} from "./traversal.ts";
import { stepStaticTraversal, validGeometry } from "./traversalStep.ts";

export {
  locate,
  mapCanonical,
  mapHash,
  type MapPathOrNearest,
  nearestReachable,
  pathOrNearest,
  pathTo,
  reachableSet,
  sinks,
} from "./movementMapQuery.ts";

// Branded indices into `MovementMap.nodes` and `MovementMap.edges`.
export type NodeId = number & { readonly __brand: "NodeId" };
export type EdgeId = number & { readonly __brand: "EdgeId" };

export interface MovementProfile extends TraversalProfile {
  readonly body: { readonly width: number; readonly height: number; readonly offset: Point };
  // Vertical climbing through a clear column, in caller units and units per second.
  readonly climb?: { readonly height: number; readonly speed: number };
}

// Static geometry only: every collider has `before` equal to `after` and no segments. The
// functions must be pure; the build calls them in no promised order.
export interface MapArea<Id> {
  readonly bounds: Readonly<Rect>;
  readonly colliders: readonly TraversalCollider<Id>[];
  // Whether a swept hitbox meets a static hazard; such spans split and such edges are invalid.
  readonly blocked: (sweep: Readonly<Rect>) => boolean;
  // Caller ids (crumbling supports, timed hazards, movers) a node's or edge's sweep depends on.
  readonly deps: (sweep: Readonly<Rect>) => readonly Id[];
  // The caller's node kind for a span; "static" when omitted.
  readonly kind?: (supportId: Id, sweep: Readonly<Rect>) => string;
}

// One jump witness: `lead` commands from the launch tick, then `hold` until landing, switching to
// `afterApex` from the first airborne tick whose vertical speed is not negative. The first command
// must jump. `jumpSpeed` replaces the profile's impulse for this script (a short hop).
export interface MapJumpScript {
  readonly lead?: readonly TraversalCommand[];
  readonly hold: TraversalCommand;
  readonly afterApex?: TraversalCommand;
  readonly jumpSpeed?: number;
}

// The fixed step every witness runs through; `stepTraversal`'s stateless overload by default.
export type MapStep<Id> = (
  context: TraversalContext<Id>,
  input: TraversalInput,
  state: TraversalState<Id>,
) => TraversalStepResult<Id>;

export interface MapBuildOptions<Id> {
  readonly dtSeconds: number;
  readonly epsilon: number;
  // Kernel ticks allowed for one leg of an edge.
  readonly horizonSteps: number;
  readonly jumps?: readonly MapJumpScript[];
  // Distance between jump launches along a span, besides both ends.
  readonly launchStride: number;
  readonly maxCollisionSteps: number;
  readonly step?: MapStep<Id>;
  // Builds only the part of the map inside this rect; see `buildMovementMap`.
  readonly window?: Readonly<Rect>;
}

// A closed range of hitbox-left x positions.
interface MapRange {
  readonly left: number;
  readonly right: number;
}

export interface MapNode<Id> {
  readonly id: NodeId;
  readonly supportId: Id;
  // Support top, which is the hitbox bottom.
  readonly y: number;
  // Hitbox-left x range whose whole hitbox is supported and clear.
  readonly left: number;
  readonly right: number;
  readonly kind: string;
  readonly deps: readonly Id[];
}

export type MapEdgeKind = "climb" | "drop" | "jump" | "walk" | "wall-top";

export interface MapEdge<Id> {
  readonly id: EdgeId;
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: MapEdgeKind;
  readonly launch: MapRange;
  readonly land: MapRange;
  // Kernel witness, proven from each sampled launch point; empty for climbs.
  readonly commands: readonly TraversalCommand[];
  readonly seconds: number;
  readonly sweep: Readonly<Rect>;
  readonly deps: readonly Id[];
}

// Nodes and edges are indexed by id; `outgoing` lists each node's edge ids in ascending order.
// `options` holds the resolved jump scripts and window and leaves out the caller's functions.
export interface MovementMap<Id> {
  readonly edges: readonly MapEdge<Id>[];
  readonly nodes: readonly MapNode<Id>[];
  readonly options: Omit<MapBuildOptions<Id>, "jumps" | "step"> & {
    readonly jumps: readonly MapJumpScript[];
  };
  readonly outgoing: readonly (readonly EdgeId[])[];
  readonly profile: MovementProfile;
  // Kernel steps spent building.
  readonly work: { readonly steps: number };
}

// A position on a node: its id and the hitbox-left x.
export interface NodeRef {
  readonly node: NodeId;
  readonly x: number;
}

export interface MapMask {
  readonly key: string;
  readonly node: (id: NodeId) => boolean;
  // Travel seconds from the path start at which the edge departs.
  readonly edge: (id: EdgeId, departSeconds: number) => boolean;
}

export type MapGoal<Id> =
  | { readonly node: NodeId }
  | { readonly point: Point; readonly radius: number }
  | { readonly predicate: (node: MapNode<Id>) => boolean };

export interface MapPath {
  readonly edges: readonly EdgeId[];
  // The start node, then each edge's target.
  readonly nodes: readonly NodeId[];
  readonly seconds: number;
}

interface Candidate {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: MapEdgeKind;
  readonly launch: number;
  readonly land: number;
  readonly commands: readonly TraversalCommand[];
  readonly seconds: number;
  readonly sweep: Readonly<Rect>;
}
interface Leg<Id> {
  readonly to: MapNode<Id>;
  readonly state: TraversalState<Id>;
  readonly commands: readonly TraversalCommand[];
  readonly sweep: Readonly<Rect> | undefined;
}
interface Resume {
  readonly begin: number;
  readonly airborne: boolean;
  readonly commands: readonly TraversalCommand[];
  readonly sweep: Rect | undefined;
}
// The x a traced leg's hitbox left must reach, from the left when d > 0 or the right when d < 0.
interface TraceLine {
  readonly d: number;
  readonly x: number;
}
// What a leg's landing can use, for ending it once it cannot land: the largest |move| its policy
// can command from the next tick, the nodes it may land on (every node when omitted), one more
// node it may not, and the trace lines a traced leg must still be able to cross.
interface Reach<Id> {
  readonly moves: number;
  readonly targets?: readonly MapNode<Id>[];
  readonly exclude?: MapNode<Id>;
  readonly pending?: readonly TraceLine[];
}
// One leg's kernel results by tick from its start, with each tick's command as
// (move + 1) * 2 + jump.
interface Trail<Id> {
  readonly context: TraversalContext<Id>;
  readonly startTick: number;
  readonly begin: number;
  readonly codes: number[];
  readonly results: TraversalStepResult<Id>[];
}
interface Trace<Id> {
  readonly states: TraversalState<Id>[];
  readonly sweeps: (Rect | undefined)[];
  readonly airborne: boolean[];
  commands: readonly TraversalCommand[];
}

// The edges of a build: candidates with the same nodes, kind and commands merge into one edge
// over their launch and landing ranges and the union of their sweeps, sorted by from, to, kind,
// ranges and commands. A window keeps the edges whose merged sweep lies inside it, within epsilon.
function mergedEdges<Id>(
  e: number,
  window: Readonly<Rect> | undefined,
  area: Pick<MapArea<Id>, "deps">,
  candidates: readonly Candidate[],
): MapEdge<Id>[] {
  const groups = new Map<string, Candidate[]>();
  for (const c of candidates) {
    const key = `${c.from}|${c.to}|${c.kind}|${commandCode(c.commands)}`;
    const group = groups.get(key);
    if (group) {
      group.push(c);
    } else {
      groups.set(key, [c]);
    }
  }
  const merged = [...groups.values()].flatMap((group) => {
    const first = group[0]!;
    let sweep: Rect | undefined;
    for (const c of group) {
      sweep = union(sweep, c.sweep);
    }
    if (window && !insideWithin(e, window, sweep!)) {
      return [];
    }
    return [
      {
        code: commandCode(first.commands),
        commands: first.commands,
        from: first.from,
        kind: first.kind,
        land: {
          left: Math.min(...group.map((c) => c.land)),
          right: Math.max(...group.map((c) => c.land)),
        },
        launch: {
          left: Math.min(...group.map((c) => c.launch)),
          right: Math.max(...group.map((c) => c.launch)),
        },
        seconds: first.seconds,
        sweep: sweep!,
        to: first.to,
      },
    ];
  });
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  merged.sort(
    (a, b) =>
      a.from - b.from ||
      a.to - b.to ||
      text(a.kind, b.kind) ||
      a.launch.left - b.launch.left ||
      a.launch.right - b.launch.right ||
      a.land.left - b.land.left ||
      a.land.right - b.land.right ||
      text(a.code, b.code),
  );
  return merged.map((m, i) => ({
    commands: m.commands,
    deps: area.deps(m.sweep),
    from: m.from,
    id: i as EdgeId,
    kind: m.kind,
    land: m.land,
    launch: m.launch,
    seconds: m.seconds,
    sweep: m.sweep,
    to: m.to,
  }));
}

/**
 * Bakes the static movement graph of one area for one profile. Spans are maximal hitbox-left ranges
 * per support with body-height headroom, split at blocked sweeps, ceiling changes within jump rise
 * and support changes; touching spans at one height are joined by `walk` edges. Edge witnesses run
 * through `options.step`. Without one, the area geometry is validated once per build, each step
 * samples a collider grid built for the area without revalidating it, and a step repeated from the
 * same state with the same command reuses its result. Work is counted in kernel steps in
 * `work.steps`, at most `horizonSteps` per leg; legs per node are at most 2 walks, 4 drops, L × S
 * jumps and L × S × T × (S + 2) wall-top legs, where L is the launch count, S the script count and
 * T the higher nodes in reach. A wall-top candidate must lie within the script's own jump rise, its
 * steered leg resumes the plain jump at the tick it first stands over the top, and a leg ends once
 * it falls below every node it can land on. Without `options.step`, a falling leg also ends once
 * no node it may use lies within the remaining ticks' reach at `walkSpeed` and `maxFallSpeed`,
 * unless its trace must still find a wall-top stop there. These cuts drop only legs whose edges the
 * kernel cannot prove.
 *
 * A `window` clips each span to the hitbox-left range whose hitbox lies inside it, drops spans left
 * empty, and keeps the edges whose merged sweep lies inside it within epsilon, so paths never leave
 * it. Where every span the window meets lies wholly inside it, the result is exactly the full
 * build's nodes inside the window and the edges among them whose sweep lies inside, renumbered in
 * the same order. A span cut by the window edge differs: its range, deps and kind are the clipped
 * range's, its launches are sampled from the clipped ends, landings past the cut find no node, and
 * an edge merged over launches on both sides of the cut keeps only the inside ones' range and
 * sweep. Ids belong to one map.
 */
export function buildMovementMap<Id>(
  options: MapBuildOptions<Id>,
  profile: MovementProfile,
  area: MapArea<Id>,
): MovementMap<Id> {
  validateBuild(options, profile, area);
  const { dtSeconds: dt, epsilon: e, horizonSteps } = options;
  const { body } = profile;
  const { height: h, width: w } = body;
  const scripts = options.jumps ?? DEFAULT_JUMP_SCRIPTS;
  const rise = Math.max(
    ...[profile.jumpSpeed, ...scripts.map((s) => s.jumpSpeed ?? 0)].map(
      (v) => (v * v) / (2 * profile.gravity),
    ),
  );
  const reach = profile.walkSpeed * horizonSteps * dt;
  const hitbox = (x: number, y: number): Rect => ({ height: h, width: w, x, y: y - h });
  const spanRect = (s: Span<Id>): Rect => ({
    height: h,
    width: s.right - s.left + w,
    x: s.left,
    y: s.y - h,
  });
  const { window } = options;
  // Spans come from the whole area, then each is clipped to the hitbox-left range whose hitbox
  // lies inside the window, so a span the window holds keeps its full-build range.
  const built = spans(options, profile, area, rise).flatMap((s) => {
    if (!window) {
      return [s];
    }
    const left = Math.max(s.left, window.x);
    const right = Math.min(s.right, window.x + window.width - w);
    return s.y - h >= window.y && s.y <= window.y + window.height && left <= right
      ? [{ ...s, left, right }]
      : [];
  });
  const nodes: MapNode<Id>[] = built.map((s, i) => ({
    deps: area.deps(spanRect(s)),
    id: i as NodeId,
    kind: area.kind?.(s.supportId, spanRect(s)) ?? "static",
    left: s.left,
    right: s.right,
    supportId: s.supportId,
    y: s.y,
  }));
  const at = (x: number, y: number) =>
    nodes.find((n) => Math.abs(n.y - y) <= e && x >= n.left - e && x <= n.right + e);
  // The lowest support top; a falling body below it lands on no node.
  const lowest = nodes.reduce((y, n) => Math.max(y, n.y), -Infinity);
  const near = colliderIndex(w + h + 4 * e, area.colliders);
  // A caller's step sees every collider; the default step samples the index.
  const geometry = { colliders: area.colliders, complete: true };
  const sample = options.step
    ? () => geometry
    : (_time: number, _dt: number, query: Readonly<Rect>) => near(query);
  const context = (jumpSpeed: number): TraversalContext<Id> => ({
    body,
    bounds: area.bounds,
    dtSeconds: dt,
    epsilon: e,
    maxCollisionSteps: options.maxCollisionSteps,
    maxDrop: area.bounds.height,
    profile: {
      gravity: profile.gravity,
      jumpSpeed,
      maxFallSpeed: profile.maxFallSpeed,
      walkSpeed: profile.walkSpeed,
    },
    safe: (request) => !area.blocked(union(request.from, request.to)),
    sampleColliders: sample,
  });
  const base = context(profile.jumpSpeed);
  const work = { steps: 0 };
  // The default step validates the static area geometry once per build, then steps without
  // revalidating each sample, a subset of it. It is deterministic, so a leg that starts from the
  // same state object, context and clock as an earlier leg from that launch point reuses that
  // leg's results for as long as its commands match. A caller's step runs every time.
  const kernel: MapStep<Id> = validGeometry(0, dt, geometry)
    ? stepStaticTraversal
    : (c, i, s) => stepTraversal(c, i, s);
  const step: MapStep<Id> = (c, input, state) => {
    work.steps++;
    return (options.step ?? kernel)(c, input, state);
  };
  // The legs run so far from each start state at this launch point.
  const trails = new Map<TraversalState<Id>, Trail<Id>[]>();
  const standAt = (x: number, n: { y: number }): TraversalState<Id> => {
    const box = hitbox(x, n.y);
    const support = supportOf(e, near(box).colliders, box)!;
    return {
      fallFromY: n.y,
      grounded: true,
      supportId: support.supportId,
      vy: 0,
      x: x - body.offset.x,
      y: n.y - h - body.offset.y,
    };
  };
  // Bounds on a falling body under the default kernel over static colliders: once airborne with
  // vy not negative it has no carrier, every contact only zeroes a velocity and gravity never
  // lifts it, so its bottom never rises, it descends at most maxFallSpeed per second and it moves
  // sideways at most walkSpeed times the largest |move| its policy can still command. The slack
  // covers rounding in the kernel's swept positions.
  const slack = (remaining: number, value: number, extent: number) =>
    1e-9 * (remaining + 1) * (1 + Math.abs(value) + extent);
  // The most a falling body at vertical speed `vy` can descend in `remaining` ticks: tick j's
  // speed is at most min(maxFallSpeed, vy + j * gravity * dt), since a contact only zeroes it.
  const descent = (remaining: number, vy: number) => {
    const g = profile.gravity * dt;
    const rising = Math.max(0, Math.min(remaining, Math.floor((profile.maxFallSpeed - vy) / g)));
    return (
      dt * (rising * vy + (g * rising * (rising + 1)) / 2) +
      (remaining - rising) * profile.maxFallSpeed * dt
    );
  };
  const landable = (
    moves: number,
    remaining: number,
    x: number,
    bottom: number,
    ry: number,
    n: MapNode<Id>,
  ): boolean => {
    const rx = remaining * moves * profile.walkSpeed * dt;
    const sx = slack(remaining, x, rx);
    const sy = slack(remaining, bottom, ry);
    return (
      n.y >= bottom - e - sy &&
      n.y <= bottom + ry + e + sy &&
      n.left - e <= x + rx + sx &&
      n.right + e >= x - rx - sx
    );
  };
  const crossed = (line: TraceLine, x: number) => (line.d > 0 ? x >= line.x : x <= line.x);
  const reachable = (moves: number, remaining: number, x: number, line: TraceLine) => {
    const rx = remaining * moves * profile.walkSpeed * dt + slack(remaining, x, 0);
    return line.d > 0 ? x + rx >= line.x : x - rx <= line.x;
  };
  // A leg ends without an edge once it falls (vy not negative, so it only descends) with its
  // bottom more than epsilon below `floor`, since no node at or above `floor` can then hold it.
  // `resume` continues a traced prefix at tick `begin`; `trace` records the state, sweep and
  // airborne flag before each tick, and the commands so far.
  const scratch: { jump: boolean; move: -1 | 0 | 1; timeSeconds: number } = {
    jump: false,
    move: 0,
    timeSeconds: 0,
  };
  const run = (
    c: TraversalContext<Id>,
    mode: "drop" | "jump" | "walk",
    from: MapNode<Id>,
    start: TraversalState<Id>,
    startTick: number,
    policy: (tick: number, state: TraversalState<Id>) => TraversalCommand,
    extra: { floor?: number; reach?: Reach<Id>; resume?: Resume; trace?: Trace<Id> } = {},
  ): Leg<Id> | undefined => {
    const { floor = lowest, reach, resume, trace } = extra;
    // With the default kernel, the nodes this falling leg can still land on, narrowed each tick,
    // and the trace lines it has not crossed yet.
    const cut = reach && !options.step ? reach : undefined;
    let landings: MapNode<Id>[] | undefined;
    let lines = cut?.pending;
    const begin = resume?.begin ?? 0;
    // Earlier legs from this start that every command so far has matched.
    let shared: Trail<Id>[] | undefined;
    let mine: Trail<Id> | undefined;
    if (!options.step) {
      const earlier = trails.get(start);
      shared = earlier?.filter(
        (t) => t.context === c && t.startTick === startTick && t.begin === begin,
      );
      mine = { begin, codes: [], context: c, results: [], startTick };
      if (earlier) {
        earlier.push(mine);
      } else {
        trails.set(start, [mine]);
      }
    }
    let state = start;
    let airborne = resume?.airborne ?? false;
    let sweep = resume?.sweep;
    const commands: TraversalCommand[] = resume ? [...resume.commands] : [];
    if (trace) {
      trace.commands = commands;
    }
    for (let tick = begin; tick < horizonSteps; tick++) {
      if (trace) {
        trace.states.push(state);
        trace.sweeps.push(sweep);
        trace.airborne.push(airborne);
        const bx = state.x + body.offset.x;
        if (lines?.some((l) => crossed(l, bx))) {
          lines = lines.filter((l) => !crossed(l, bx));
        }
      }
      const command = policy(tick, state);
      // The default kernel keeps no reference to its input, so it reuses one object.
      const input = options.step ? { jump: false, move: 0 as -1 | 0 | 1, timeSeconds: 0 } : scratch;
      input.jump = command.jump;
      input.move = command.move;
      input.timeSeconds = (startTick + tick) * dt;
      let result: TraversalStepResult<Id> | undefined;
      if (mine) {
        const code = (input.move + 1) * 2 + (input.jump ? 1 : 0);
        const k = mine.codes.length;
        if (shared?.length) {
          shared = shared.filter((t) => t.codes[k] === code);
          result = shared[0]?.results[k];
        }
        mine.codes.push(code);
        result ??= step(c, input, state);
        mine.results.push(result);
      } else {
        result = step(c, input, state);
      }
      if (result.status !== "ok") {
        return undefined;
      }
      commands.push({ jump: command.jump, move: command.move });
      for (const s of result.segments) {
        sweep = union3(sweep, s.from, s.to);
      }
      const previousX = state.x;
      state = result.state;
      if (!state.grounded) {
        if (mode === "walk") {
          return undefined;
        }
        airborne = true;
        if (state.vy >= 0 && state.y + body.offset.y + h > floor + e) {
          return undefined;
        }
        if (cut && state.vy >= 0) {
          const remaining = horizonSteps - 1 - tick;
          const x = state.x + body.offset.x;
          const bottom = state.y + body.offset.y + h;
          // A body that cannot leave the hitbox-left range of its own span, every point of which
          // has full support, meets that support before it can sink more than epsilon below it.
          const rx = remaining * cut.moves * profile.walkSpeed * dt + slack(remaining, x, 0);
          const held = bottom <= from.y + e && x - rx >= from.left && x + rx <= from.right;
          const fall = descent(remaining, state.vy);
          // Narrow in place; the bounds only shrink as the leg falls.
          landings ??= [...(cut.targets ?? nodes)];
          let kept = 0;
          for (const n of landings) {
            if (
              n !== from &&
              n !== cut.exclude &&
              !(held && n.y > from.y + e) &&
              landable(cut.moves, remaining, x, bottom, fall, n)
            ) {
              landings[kept++] = n;
            }
          }
          landings.length = kept;
          if (landings.length === 0 && !lines?.some((l) => reachable(cut.moves, remaining, x, l))) {
            return undefined;
          }
        }
        continue;
      }
      const node = at(state.x + body.offset.x, state.y + body.offset.y + h);
      if (!node) {
        return undefined;
      }
      if (airborne || node.id !== from.id) {
        // A drop that stays grounded onto another node is a walk, and a jump must leave the ground.
        return node.id === from.id || (!airborne && mode !== "walk")
          ? undefined
          : { commands, state, sweep, to: node };
      }
      if (mode === "jump" || state.x === previousX) {
        return undefined;
      }
      // Still on its own span: a walk or drop, whose grounded moves are at most 1, leaves only
      // past an end, and every hitbox-left x more than twice epsilon inside both ends has full
      // support and locates no other node.
      if (cut) {
        const remaining = horizonSteps - 1 - tick;
        const x = state.x + body.offset.x;
        const rx = remaining * profile.walkSpeed * dt + slack(remaining, x, 0);
        if (x - rx > from.left + 2 * e && x + rx < from.right - 2 * e) {
          return undefined;
        }
      }
    }
    return undefined;
  };
  const movesOf = (script: MapJumpScript) =>
    Math.max(
      Math.abs(script.hold.move),
      Math.abs(script.afterApex?.move ?? 0),
      ...(script.lead ?? []).map((c) => Math.abs(c.move)),
    );
  const scriptPolicy = (
    script: MapJumpScript,
    target?: (x: number) => boolean,
    pastApex = false,
  ): ((tick: number, state: TraversalState<Id>) => TraversalCommand) => {
    let apex = pastApex;
    let stopped = false;
    const lead = script.lead ?? [];
    return (tick, state) => {
      apex ||= !state.grounded && state.vy >= 0;
      stopped ||= target?.(state.x + body.offset.x) ?? false;
      const command =
        tick < lead.length
          ? lead[tick]!
          : apex && script.afterApex
            ? script.afterApex
            : script.hold;
      return stopped ? { jump: command.jump, move: 0 } : command;
    };
  };
  const candidates: Candidate[] = [];
  const add = (kind: MapEdgeKind, from: MapNode<Id>, launch: number, legs: readonly Leg<Id>[]) => {
    const last = legs[legs.length - 1]!;
    const commands = legs.flatMap((l) => l.commands);
    let sweep: Rect | undefined;
    for (const l of legs) {
      if (l.sweep) {
        sweep = union(sweep, l.sweep);
      }
    }
    candidates.push({
      commands,
      from: from.id,
      kind,
      land: last.state.x + body.offset.x,
      launch,
      seconds: commands.length * dt,
      sweep: sweep ?? hitbox(launch, from.y),
      to: last.to.id,
    });
  };
  const launches = (n: MapNode<Id>) => {
    const xs = [n.left];
    for (let x = n.left + options.launchStride; x < n.right - e; x += options.launchStride) {
      xs.push(x);
    }
    if (n.right > n.left) {
      xs.push(n.right);
    }
    return xs;
  };
  const ahead = (d: number, x: number, n: MapNode<Id>) =>
    d > 0
      ? n.right >= x - e && n.left <= x + reach + e
      : d < 0
        ? n.left <= x + e && n.right >= x - reach - e
        : n.left <= x + e && n.right >= x - e;
  // The default step shares one context per jump speed, so equal scripts share steps.
  const speeds = new Map([[profile.jumpSpeed, base]]);
  const contexts = scripts.map((s) => {
    if (s.jumpSpeed === undefined) {
      return base;
    }
    if (options.step) {
      return context(s.jumpSpeed);
    }
    const shared = speeds.get(s.jumpSpeed) ?? context(s.jumpSpeed);
    speeds.set(s.jumpSpeed, shared);
    return shared;
  });
  // The highest free-flight point of each script's jump above the launch, plus a tolerance for
  // rounding in the kernel's swept positions. A ceiling only zeroes upward speed, so no witness
  // rises higher. A falling body can rest on a partly supporting top and keep its height, so time
  // in the air does not bound horizontal reach.
  const peaks = contexts.map((c) => {
    let vy = -c.profile.jumpSpeed;
    let height = 0;
    let peak = 0;
    for (let k = 0; k < horizonSteps && vy < 0; k++) {
      vy = Math.min(profile.maxFallSpeed, vy + profile.gravity * dt);
      height -= vy * dt;
      peak = Math.max(peak, height);
    }
    return peak + 2 * e + 1e-7 * (1 + peak + Math.abs(area.bounds.y) + area.bounds.height);
  });
  for (const from of nodes) {
    // One start state per launch point, so legs from it share their common steps.
    const starts = new Map<number, TraversalState<Id>>();
    trails.clear();
    const standing = (x: number): TraversalState<Id> => {
      let state = starts.get(x);
      if (!state) {
        state = standAt(x, from);
        starts.set(x, state);
      }
      return state;
    };
    // Walks across a seam with a touching span at the same height.
    for (const [d, x] of [
      [1, from.right],
      [-1, from.left],
    ] as const) {
      const touching = nodes.some(
        (n) =>
          n !== from &&
          Math.abs(n.y - from.y) <= e &&
          Math.abs((d > 0 ? n.left : n.right) - x) <= e,
      );
      if (touching) {
        const leg = run(base, "walk", from, standing(x), 0, () => ({ jump: false, move: d }), {
          reach: { moves: 1 },
        });
        if (leg) {
          add("walk", from, x, [leg]);
        }
      }
    }
    // Drops off each end with move held and with move released once airborne.
    for (const [d, x] of [
      [1, from.right],
      [-1, from.left],
    ] as const) {
      if (!nodes.some((n) => n.y > from.y + e && (d > 0 ? n.right + w > x : n.left < x + w))) {
        continue;
      }
      for (const release of [false, true]) {
        const policy = (_: number, s: TraversalState<Id>): TraversalCommand => ({
          jump: false,
          move: release && !s.grounded ? 0 : d,
        });
        const leg = run(base, "drop", from, standing(x), 0, policy, {
          reach: { moves: release ? 0 : 1 },
        });
        if (leg) {
          add("drop", from, x, [leg]);
        }
      }
    }
    const xs = launches(from);
    const inReach = (n: MapNode<Id>) => n !== from && n.y >= from.y - rise - e;
    for (const x of xs) {
      trails.clear();
      // The higher nodes each script's wall-top legs from this launch can steer onto.
      const wallTops = scripts.map((script, i) => {
        const d = script.hold.move;
        return d === 0
          ? []
          : nodes.filter(
              (top) =>
                inReach(top) &&
                top.y < from.y - e &&
                ahead(d, x, top) &&
                !(from.y - top.y > peaks[i]!),
            );
      });
      const plain: { leg: Leg<Id> | undefined; trace: Trace<Id> }[] = [];
      scripts.forEach((script, i) => {
        const d = script.hold.move;
        if (!nodes.some((n) => inReach(n) && ahead(d, x, n))) {
          return;
        }
        const trace: Trace<Id> = { airborne: [], commands: [], states: [], sweeps: [] };
        // The plain trace must still find where it first stands over each wall top.
        const pending = wallTops[i]!.map((top) => ({ d, x: d > 0 ? top.left - e : top.right + e }));
        const leg = run(contexts[i]!, "jump", from, standing(x), 0, scriptPolicy(script), {
          reach: { moves: movesOf(script), pending },
          trace,
        });
        plain[i] = { leg, trace };
        if (leg) {
          add("jump", from, x, [leg]);
        }
      });
      // Wall tops: steer onto a higher node, stop over it, then continue the same way. The steered
      // run matches the plain jump until the tick it first stands over the top, so it resumes the
      // plain trace there, and one run serves every top that stops it at the same tick.
      scripts.forEach((script, i) => {
        const d = script.hold.move;
        const traced = plain[i];
        if (d === 0 || !traced) {
          return;
        }
        const { leg: plainLeg, trace } = traced;
        const c = contexts[i]!;
        const tops: { top: MapNode<Id>; stop: number }[] = [];
        for (const top of wallTops[i]!) {
          const over = (bx: number) => (d > 0 ? bx >= top.left - e : bx <= top.right + e);
          tops.push({ stop: trace.states.findIndex((s) => over(s.x + body.offset.x)), top });
        }
        const floors = new Map<number, number>();
        for (const { stop, top } of tops) {
          floors.set(stop, Math.max(floors.get(stop) ?? -Infinity, top.y));
        }
        const steered = new Map<number, Leg<Id> | undefined>();
        for (const [stop, floor] of floors) {
          if (stop < 0) {
            steered.set(stop, plainLeg);
            continue;
          }
          const lead = trace.states.slice(0, stop);
          const resume: Resume = {
            airborne: trace.airborne[stop]!,
            begin: stop,
            commands: trace.commands.slice(0, stop),
            sweep: trace.sweeps[stop],
          };
          const policy = scriptPolicy(
            script,
            () => true,
            lead.some((s) => !s.grounded && s.vy >= 0),
          );
          // Only a landing on a top this stop serves makes an edge, and the stopped policy no
          // longer moves.
          const targets = tops.filter((t) => t.stop === stop).map((t) => t.top);
          const leg = run(c, "jump", from, trace.states[stop]!, 0, policy, {
            floor,
            reach: { moves: 0, targets },
            resume,
          });
          steered.set(stop, leg);
        }
        for (const { stop, top } of tops) {
          const first = steered.get(stop);
          if (first?.to !== top) {
            continue;
          }
          const tick = first.commands.length;
          const onward: Leg<Id>[] = [];
          scripts.forEach((next, j) => {
            if (next.hold.move === d) {
              const leg = run(contexts[j]!, "jump", top, first.state, tick, scriptPolicy(next), {
                reach: { exclude: from, moves: movesOf(next) },
              });
              if (leg) {
                onward.push(leg);
              }
            }
          });
          const fall = run(base, "drop", top, first.state, tick, () => ({ jump: false, move: d }), {
            reach: { exclude: from, moves: 1 },
          });
          if (fall) {
            onward.push(fall);
          }
          for (const leg of onward) {
            if (leg.to !== from) {
              add("wall-top", from, x, [first, leg]);
            }
          }
        }
      });
    }
    // Climbs through a clear column onto a support top within the climb height.
    if (profile.climb) {
      const { height: climbHeight, speed } = profile.climb;
      for (const top of nodes) {
        const height = from.y - top.y;
        const left = Math.max(from.left, top.left);
        const right = Math.min(from.right, top.right);
        if (height <= e || height > climbHeight + e || left > right + e) {
          continue;
        }
        const columns = [left];
        for (let x = left + options.launchStride; x < right - e; x += options.launchStride) {
          columns.push(x);
        }
        columns.push(right);
        for (const x of columns) {
          const column: Rect = { height: height + h, width: w, x, y: top.y - h };
          if (
            area.colliders.some((c) => c.kind === "solid" && overlapsWithin(e, column, c.before)) ||
            area.blocked(column)
          ) {
            continue;
          }
          candidates.push({
            commands: [],
            from: from.id,
            kind: "climb",
            land: x,
            launch: x,
            seconds: height / speed,
            sweep: column,
            to: top.id,
          });
          break;
        }
      }
    }
  }
  const edges = mergedEdges(e, window, area, candidates);
  const outgoing: EdgeId[][] = nodes.map(() => []);
  for (const edge of edges) {
    outgoing[edge.from]!.push(edge.id);
  }
  return {
    edges,
    nodes,
    options: {
      dtSeconds: dt,
      epsilon: e,
      horizonSteps,
      jumps: scripts,
      launchStride: options.launchStride,
      maxCollisionSteps: options.maxCollisionSteps,
      ...(window && { window: { ...window } }),
    },
    outgoing,
    profile,
    work: { steps: work.steps },
  };
}
