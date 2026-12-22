// A movement map's queries and canonical form, which `movementMap` exports again. Not a package
// export.
import { fnv1a64 } from "../fnv1a64.ts";
import { clamp } from "../numbers.ts";
import type { Point, Rect } from "../rect.ts";
import type {
  EdgeId,
  MapGoal,
  MapJumpScript,
  MapMask,
  MapNode,
  MapPath,
  MovementMap,
  NodeId,
  NodeRef,
} from "./movementMap.ts";
import { popSearchEntry, pushSearchEntry } from "./searchHeap.ts";
import type { TraversalCommand } from "./traversal.ts";

export function commandCode(commands: readonly TraversalCommand[]): string {
  return commands.map((c) => (c.jump ? "LSR" : "lsr")[c.move + 1]).join("");
}

// The node whose span holds the body's hitbox (bottom on the support top, left x in range); the
// lowest id wins where spans share a seam.
export function locate<Id>(map: MovementMap<Id>, body: Readonly<Rect>): NodeRef | undefined {
  const e = map.options.epsilon;
  const bottom = body.y + body.height;
  const node = map.nodes.find(
    (n) => Math.abs(n.y - bottom) <= e && body.x >= n.left - e && body.x <= n.right + e,
  );
  return node && { node: node.id, x: clamp(node.left, node.right, body.x) };
}

interface Arrival {
  readonly seconds: number;
  readonly node: NodeId;
  readonly x: number;
  readonly edge: EdgeId | -1;
  readonly previous: Arrival | undefined;
}
function before(a: Arrival, b: Arrival): boolean {
  return (a.seconds - b.seconds || a.node - b.node || a.edge - b.edge) < 0;
}

// Dijkstra on seconds: edge seconds plus walking within a node from the arrival x to the launch
// range at walkSpeed. Each edge settles once, at its earliest arrival the mask accepts, since a
// node's best departure depends on its arrival x. Arrivals settle in order of seconds, then node
// id, then edge id. Equal seconds over one edge go to the arrival generated first: arrivals are
// generated as their predecessors settle, so the one whose predecessor settled first wins.
// Returns the first arrival per node, or the arrival that satisfied `stop`.
//
// Masks are pure within a query, so each node's verdict is asked once, and an edge's mask is
// asked only for an arrival earlier than every arrival already accepted for that edge, since a
// later one cannot settle it. The edge check stays at generation: deferring it to settling would
// let an earlier arrival the mask later rejects suppress a later one it accepts.
function search<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
  startSeconds: number,
  stop: ((node: MapNode<Id>) => boolean) | undefined,
): { readonly first: Map<NodeId, Arrival>; readonly found: Arrival | undefined } {
  const first = new Map<NodeId, Arrival>();
  const { edges, nodes, outgoing } = map;
  if (!nodes[from.node] || !Number.isFinite(from.x)) {
    throw new RangeError("Unknown movement map node");
  }
  if (!mask.node(from.node)) {
    return { first, found: undefined };
  }
  const { walkSpeed } = map.profile;
  // Node verdicts: 0 not asked, 1 open, 2 masked.
  const verdicts = new Uint8Array(nodes.length);
  verdicts[from.node] = 1;
  // Edge states: 0 no arrival, 1 an accepted arrival pending at `pending` seconds, 2 settled.
  const states = new Uint8Array(edges.length);
  const pending = new Float64Array(edges.length);
  const heap: Arrival[] = [];
  pushSearchEntry(before, heap, {
    edge: -1,
    node: from.node,
    previous: undefined,
    seconds: startSeconds,
    x: from.x,
  });
  while (heap.length) {
    const arrival = popSearchEntry(before, heap)!;
    // Only the start arrival has no edge. A superseded arrival pops after the earlier one that
    // settled its edge.
    if (arrival.edge !== -1) {
      if (states[arrival.edge] === 2) {
        continue;
      }
      states[arrival.edge] = 2;
    }
    const node = nodes[arrival.node]!;
    if (!first.has(node.id)) {
      first.set(node.id, arrival);
      if (stop?.(node)) {
        return { first, found: arrival };
      }
    }
    for (const id of outgoing[node.id]!) {
      const state = states[id]!;
      if (state === 2) {
        continue;
      }
      const edge = edges[id]!;
      let verdict = verdicts[edge.to]!;
      if (verdict === 0) {
        verdict = mask.node(edge.to) ? 1 : 2;
        verdicts[edge.to] = verdict;
      }
      if (verdict === 2) {
        continue;
      }
      const p = clamp(edge.launch.left, edge.launch.right, arrival.x);
      const distance = Math.abs(arrival.x - p);
      const walk = distance === 0 ? 0 : distance / walkSpeed;
      const depart = arrival.seconds + walk;
      if (!Number.isFinite(depart)) {
        continue;
      }
      const seconds = depart + edge.seconds;
      if ((state === 1 && !(seconds < pending[id]!)) || !mask.edge(id, depart)) {
        continue;
      }
      states[id] = 1;
      pending[id] = seconds;
      pushSearchEntry(before, heap, {
        edge: id,
        node: edge.to,
        previous: arrival,
        seconds,
        x: clamp(edge.land.left, edge.land.right, edge.land.left + (p - edge.launch.left)),
      });
    }
  }
  return { first, found: undefined };
}

function distanceTo<Id>(map: MovementMap<Id>, point: Point, node: MapNode<Id>): number {
  const half = map.profile.body.width / 2;
  const dx = Math.max(0, node.left + half - point.x, point.x - node.right - half);
  return Math.hypot(dx, point.y - node.y);
}

function goalTest<Id>(map: MovementMap<Id>, goal: MapGoal<Id>): (node: MapNode<Id>) => boolean {
  return "node" in goal
    ? (n) => n.id === goal.node
    : "point" in goal
      ? (n) => distanceTo(map, goal.point, n) <= goal.radius
      : goal.predicate;
}

// The path along an arrival chain, from the search start to the arrival.
function pathOf(found: Arrival): MapPath {
  const edges: EdgeId[] = [];
  const nodes: NodeId[] = [];
  for (let a: Arrival | undefined = found; a; a = a.previous) {
    nodes.push(a.node);
    if (a.edge !== -1) {
      edges.push(a.edge);
    }
  }
  return { edges: edges.reverse(), nodes: nodes.reverse(), seconds: found.seconds };
}

// The first arrival at the reachable node nearest the point, then the earliest, then the lowest id.
function nearestArrival<Id>(
  map: MovementMap<Id>,
  toward: Point,
  first: ReadonlyMap<NodeId, Arrival>,
): Arrival | undefined {
  let best: { arrival: Arrival; distance: number } | undefined;
  for (const [id, arrival] of first) {
    const distance = distanceTo(map, toward, map.nodes[id]!);
    if (
      !best ||
      (distance - best.distance ||
        arrival.seconds - best.arrival.seconds ||
        id - best.arrival.node) < 0
    ) {
      best = { arrival, distance };
    }
  }
  return best?.arrival;
}

function positionToward<Id>(map: MovementMap<Id>, toward: Point, id: NodeId): NodeRef {
  const node = map.nodes[id]!;
  return { node: id, x: clamp(node.left, node.right, toward.x - map.profile.body.width / 2) };
}

// The fastest path under the mask, from a node position to the first node meeting the goal. A
// `point` goal accepts a node whose hitbox bottom-centre range lies within `radius` of the point.
export function pathTo<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
  goal: MapGoal<Id>,
): MapPath | undefined {
  const { found } = search(map, mask, from, 0, goalTest(map, goal));
  return found && pathOf(found);
}

// Every node reachable under the mask, in id order.
export function reachableSet<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
): ReadonlySet<NodeId> {
  const { first } = search(map, mask, from, 0, undefined);
  return new Set([...first.keys()].sort((a, b) => a - b));
}

// The reachable position nearest the point (hitbox bottom-centre distance), then the earliest
// arrival, then the lowest node id.
export function nearestReachable<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
  toward: Point,
): NodeRef | undefined {
  const { first } = search(map, mask, from, 0, undefined);
  const nearest = nearestArrival(map, toward, first);
  return nearest && positionToward(map, toward, nearest.node);
}

export interface MapPathOrNearest {
  // What `pathTo` returns for the goal.
  readonly path: MapPath | undefined;
  // Without a path: what `nearestReachable` returns toward the point, and the path `pathTo`
  // returns to its node. Undefined when there is a path or no node is reachable.
  readonly fallback: { readonly target: NodeRef; readonly path: MapPath } | undefined;
}

// `pathTo` for the goal, else `nearestReachable` toward the point with the path to it, from one
// search: a search that never meets the goal settles every arrival the unstopped search does.
export function pathOrNearest<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
  goal: MapGoal<Id>,
  toward: Point,
): MapPathOrNearest {
  const { first, found } = search(map, mask, from, 0, goalTest(map, goal));
  if (found) {
    return { fallback: undefined, path: pathOf(found) };
  }
  const nearest = nearestArrival(map, toward, first);
  return {
    fallback: nearest && {
      path: pathOf(nearest),
      target: positionToward(map, toward, nearest.node),
    },
    path: undefined,
  };
}

// Reachable nodes from which no exit is reachable when leaving at the earliest arrival, in id order.
export function sinks<Id>(
  map: MovementMap<Id>,
  mask: MapMask,
  from: NodeRef,
  exits: readonly NodeId[],
): readonly NodeId[] {
  const targets = new Set(exits);
  const { first } = search(map, mask, from, 0, undefined);
  const result: NodeId[] = [];
  for (const id of [...first.keys()].sort((a, b) => a - b)) {
    const arrival = first.get(id)!;
    if (
      !targets.has(id) &&
      !search(map, mask, { node: id, x: arrival.x }, arrival.seconds, (n) => targets.has(n.id))
        .found
    ) {
      result.push(id);
    }
  }
  return result;
}

const rectText = (rect: Readonly<Rect>) => `${rect.x},${rect.y},${rect.width},${rect.height}`;
const scriptText = (script: MapJumpScript) =>
  [
    commandCode(script.lead ?? []),
    commandCode([script.hold]),
    script.afterApex ? commandCode([script.afterApex]) : "-",
    script.jumpSpeed ?? "-",
  ].join("/");

// The canonical form, one line per entry joined by "\n", numbers in JavaScript's shortest
// round-trip form, caller ids (support ids and deps) as depKey values, deps joined by "," in the
// area's order, and commands one character each (l, s or r for move -1, 0 or 1, upper case when
// jump is true). A jump script is <lead>/<hold>/<afterApex or ->/<jumpSpeed or ->; scripts and
// ranges are joined by ",". The caller's step is not part of the form.
//   movement-map 1
//   options <dtSeconds> <epsilon> <horizonSteps> <launchStride> <maxCollisionSteps> <scripts>
//   window <x>,<y>,<width>,<height>                         (only when built with a window)
//   profile <width>,<height>,<offset x>,<offset y> <walkSpeed> <gravity> <jumpSpeed>
//     <maxFallSpeed> <climb height>,<climb speed or -,->
//   node <id> <kind> <y> <left>,<right> <support> <deps>                       (in id order)
//   edge <id> <from> <to> <kind> <launch left>,<right> <land left>,<right> <seconds> <sweep>
//     <deps> <commands>                                                       (in id order)
// The profile and edge lines are single lines; they wrap here only for width.
export function mapCanonical<Id>(depKey: (id: Id) => string, map: MovementMap<Id>): string {
  const deps = (ids: readonly Id[]) => ids.map(depKey).join(",");
  const { options: o, profile: p } = map;
  const { body } = p;
  const climb = p.climb ? `${p.climb.height},${p.climb.speed}` : "-,-";
  const lines = [
    "movement-map 1",
    `options ${o.dtSeconds} ${o.epsilon} ${o.horizonSteps} ${o.launchStride} ` +
      `${o.maxCollisionSteps} ${o.jumps.map(scriptText).join(",")}`,
    ...(o.window === undefined ? [] : [`window ${rectText(o.window)}`]),
    `profile ${body.width},${body.height},${body.offset.x},${body.offset.y} ${p.walkSpeed} ` +
      `${p.gravity} ${p.jumpSpeed} ${p.maxFallSpeed} ${climb}`,
    ...map.nodes.map(
      (n) =>
        `node ${n.id} ${n.kind} ${n.y} ${n.left},${n.right} ${depKey(n.supportId)} ${deps(n.deps)}`,
    ),
    ...map.edges.map(
      (edge) =>
        `edge ${edge.id} ${edge.from} ${edge.to} ${edge.kind} ` +
        `${edge.launch.left},${edge.launch.right} ${edge.land.left},${edge.land.right} ` +
        `${edge.seconds} ${rectText(edge.sweep)} ${deps(edge.deps)} ${commandCode(edge.commands)}`,
    ),
  ];
  return lines.join("\n");
}

// FNV-1a 64 of mapCanonical, as 16 lowercase hex digits.
export function mapHash<Id>(depKey: (id: Id) => string, map: MovementMap<Id>): string {
  return fnv1a64(mapCanonical(depKey, map));
}
