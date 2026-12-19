import { isNonnegativeSafeInteger } from "../../json.ts";
import type { Point, Rect } from "../../rect.ts";
import { type ActionProjection, IDENTITY_PROJECTION, projectRect } from "../projection.ts";
import { checkWholeUnits } from "../wholeUnits.ts";
import type { ButtonRole, ButtonSize } from "./buttonLayout.ts";
import { HIT_RULE, hitMargin, type HitRule, pressedArea } from "./hitAreas.ts";
import { BUTTON_GAP, SMALL_BUTTON_GAP, STACK_BUTTON_GAP } from "./spacing.ts";

// Action groups: a row or a stack of action faces that owns the spacing between them and each
// face's press area. Every input and output is a whole game unit. Layout boxes equal the drawn
// faces (outer ink bounds, lip included); gaps are measured between them. Each press area reaches
// past its face by the press margin, clamped toward a neighbour to its share of the space between
// them, so press areas never overlap and never change layout; with nearest overlap they keep their
// full size and a press goes to the nearest face centre. Where a length splits unevenly the
// odd unit goes to the right or bottom side: centring leaves it after the content, and the later
// of two neighbours takes it of the space between them.

export type ActionAxis = "row" | "stack";

// group: a centred row or stack. footer: pinned edges, secondary actions from the left edge, the
// primary at the right edge and an optional middle slot (a pager) centred between them; without a
// middle slot, align auto centres two actions as a group and align centre any count. A footer
// action may take an edge.
export type ActionVariant = "group" | "footer";

// A footer action's own edge, whatever its role and count: start runs from the left edge and end
// ends at the right edge, each in the caller's order. Any visible action with an edge puts the
// whole row in the edge-pinned layout (placeRow).
export type ActionEdge = "start" | "end";

// A footer's placement without a middle slot or a visible edge. auto: one or two actions centred
// as a group, the primary on the right, and three or more at pinned edges. edges: pinned edges for
// two or more, a sole action centred. centre: every action centred as a group, the primary on the
// right, at any count; it takes no middle slot or visible edge. With a middle slot or an edge
// every action is at its edge.
export type ActionFooterAlign = "auto" | "centre" | "edges";

// The gaps between neighbouring faces side by side (row) and stacked (stack). A game names an
// override for an exempt layout, so every exception stays explicit and searchable. These are
// separate from the layout tree's row, group and panel spacing.
export interface ActionGap {
  readonly name: string;
  readonly row: number;
  readonly stack: number;
}

export const ACTION_GAPS = {
  small: { name: "small", row: SMALL_BUTTON_GAP, stack: SMALL_BUTTON_GAP },
  standard: { name: "standard", row: BUTTON_GAP, stack: STACK_BUTTON_GAP },
} as const satisfies Record<string, ActionGap>;

export type ActionGapSelection = keyof typeof ACTION_GAPS | ActionGap;

// How far a press area reaches past its face before clamping: the shared hit rule (rounded up to a
// whole unit and grown to its minimum target) or a fixed margin.
export type ActionPress = HitRule | { readonly margin: number };

// How press areas meet between neighbouring actions. clamp: each outset is clamped to its share of
// the space between the faces, so press areas never overlap. nearest: each press area keeps its
// full size and may overlap a neighbour's; a press goes to the action whose face centre is nearest
// (pressedAction). Toward a footer's middle slot both clamp.
export type ActionPressOverlap = "clamp" | "nearest";

// Maps a whole-unit edge to the caller's output space (projection.ts).
export type { ActionProjection };

export interface ActionOutset {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

export interface ActionItem<K> {
  readonly key: K;
  readonly role: ButtonRole;
  // The face's outer ink bounds, lip included: data sizes or measured labels plus padding.
  readonly size: ButtonSize;
  // Hidden actions keep their identity but take no space and do not count.
  readonly hidden?: boolean;
  // Art-locked faces keep their size in a stack instead of stretching to the shared width.
  readonly locked?: boolean;
  // The footer edge the action sits at; footer only.
  readonly edge?: ActionEdge;
}

// What the arrangements take: an ActionItem whose size may be left out while it is hidden, or
// be zero there, as a hidden element measures. A shown item without a size throws.
export type ArrangeItem<K> = Omit<ActionItem<K>, "size"> & {
  readonly size?: ButtonSize | undefined;
};

const isSized = <K>(item: ArrangeItem<K>): item is ActionItem<K> => item.size !== undefined;

export interface ActionGroupContext<K = unknown, T = never> {
  // The room across, in whole units. A row that does not fit stacks.
  readonly width: number;
  // The footer's placement; footer only. Default auto.
  readonly align?: ActionFooterAlign;
  readonly axis?: "auto" | ActionAxis;
  readonly gap?: ActionGapSelection;
  // The footer's middle slot size; footer only.
  readonly middle?: ButtonSize;
  readonly origin?: Point;
  readonly press?: ActionPress;
  readonly pressOverlap?: ActionPressOverlap;
  readonly project?: ActionProjection;
  // Stacked faces share the widest face's width (content) or the whole room (fill).
  readonly stackWidth?: "content" | "fill";
  readonly variant?: ActionVariant;
  // The game's text placement, from the projected face. Omit to leave text to the game.
  readonly placeText?: (face: Rect, item: ActionItem<K>) => T;
}

export interface PlacedAction<K, T = never> {
  readonly face: Rect;
  readonly hidden: false;
  readonly key: K;
  // The place in visual order among visible actions: start actions, the other secondary actions,
  // the primary, then end actions.
  readonly order: number;
  // How far the action takes presses past its face: the press area, or with nearest overlap the
  // part of it where this face's centre is nearest along the group's axis (what the DOM draws).
  readonly outset: ActionOutset;
  // The press area. With nearest overlap it may overlap a neighbour's.
  readonly press: Rect;
  readonly role: ButtonRole;
  readonly text?: T;
}

interface HiddenAction<K> {
  readonly hidden: true;
  readonly key: K;
  readonly role: ButtonRole;
}

export interface ActionArrangement<K, T = never> {
  // In the caller's order.
  readonly actions: readonly (HiddenAction<K> | PlacedAction<K, T>)[];
  readonly axis: ActionAxis;
  readonly gap: ActionGap;
  // The group box: the whole room across and the content's height.
  readonly group: Rect;
  readonly middle?: Rect;
  readonly pressOverlap: ActionPressOverlap;
  readonly variant: ActionVariant;
}

// Fills the row while keeping each action at least its minimum width. Returns undefined when the
// minima and gaps do not fit. Any odd units go to later actions among the smallest widths.
export function allocateActionRowWidths(
  context: { readonly width: number; readonly gap: number },
  minimumWidths: readonly number[],
): readonly number[] | undefined {
  const { gap, width } = context;
  const widths = [...minimumWidths];
  for (const length of [width, gap, ...widths]) {
    if (!isNonnegativeSafeInteger(length)) {
      throw new RangeError("Action row lengths must be nonnegative safe integers");
    }
  }
  if (widths.length === 0) {
    return widths;
  }

  let remaining = widths.reduce(
    (space, minimum) => space - minimum,
    width - (widths.length - 1) * gap,
  );
  if (remaining < 0) {
    return undefined;
  }

  // Raise the smallest widths together until the next minimum joins them or the space runs out.
  const sorted = [...widths].sort((a, b) => a - b);
  let level = sorted[0]!;
  let count = 1;
  for (; count < sorted.length; count += 1) {
    const next = sorted[count]!;
    const cost = (next - level) * count;
    if (cost > remaining) {
      break;
    }
    remaining -= cost;
    level = next;
  }
  level += Math.floor(remaining / count);
  let remainder = remaining % count;
  for (let index = widths.length - 1; index >= 0; index -= 1) {
    if (widths[index]! <= level) {
      widths[index] = level;
      if (remainder > 0) {
        widths[index] = level + 1;
        remainder -= 1;
      }
    }
  }
  return widths;
}

function resolveGap(selection: ActionGapSelection): ActionGap {
  if (typeof selection === "string") {
    if (!Object.hasOwn(ACTION_GAPS, selection)) {
      throw new RangeError(`Unknown action gap: ${selection}`);
    }
    return ACTION_GAPS[selection];
  }
  if (selection.name.trim() === "" || Object.hasOwn(ACTION_GAPS, selection.name)) {
    throw new RangeError("An action gap override needs its own nonempty name");
  }
  checkWholeUnits("gap.row", 0, selection.row);
  checkWholeUnits("gap.stack", 0, selection.stack);
  return { name: selection.name, row: selection.row, stack: selection.stack };
}

// A row's width in whole units: its faces' widths and the gap's row gap between each pair, the
// standard gap when gap is undefined. Throws RangeError on an unknown gap or a width that is not
// a whole number of units.
export function rowWidth(gap: ActionGapSelection | undefined, widths: readonly number[]): number {
  const between = resolveGap(gap ?? "standard").row;
  for (const width of widths) {
    checkWholeUnits("width", 0, width);
  }
  return widths.reduce((sum, width) => sum + width, 0) + Math.max(0, widths.length - 1) * between;
}

// Space either side of a face along one axis, before and after it.
interface Span {
  after: number;
  before: number;
}

function desiredOutset(press: ActionPress, size: ButtonSize): { x: Span; y: Span } {
  if ("margin" in press) {
    const span = () => ({ after: press.margin, before: press.margin });
    return { x: span(), y: span() };
  }
  const margin = Math.ceil(hitMargin(press, { ...size, x: 0, y: 0 }));
  const grow = (length: number): Span => {
    const extra = Math.max(0, Math.ceil(press.minTarget) - (length + 2 * margin));
    return { after: margin + Math.ceil(extra / 2), before: margin + Math.floor(extra / 2) };
  };
  return { x: grow(size.width), y: grow(size.height) };
}

function validatePress(press: ActionPress): void {
  if ("margin" in press) {
    checkWholeUnits("press.margin", 0, press.margin);
    return;
  }
  for (const name of ["leastMargin", "marginShare", "minTarget", "mostMargin"] as const) {
    if (!Number.isFinite(press[name]) || press[name] < 0) {
      throw new RangeError(`press.${name} must be finite and nonnegative`);
    }
  }
}

// Validates items and returns the visible ones in visual order: start actions, the other
// secondary actions, the primary, then end actions, each in the caller's order. Only a footer's
// actions (footer true) take an edge.
function orderItems<K>(footer: boolean, items: readonly ArrangeItem<K>[]): ActionItem<K>[] {
  const keys = new Set<K>();
  for (const item of items) {
    if (item.role !== "primary" && item.role !== "secondary" && item.role !== "navigation") {
      throw new RangeError("Unknown button role");
    }
    if (item.edge !== undefined) {
      if (item.edge !== "start" && item.edge !== "end") {
        throw new RangeError("Unknown action edge");
      }
      if (!footer) {
        throw new RangeError("Only a footer action takes an edge");
      }
    }
    if (item.size !== undefined) {
      // A hidden element measures empty (no layout box), so a hidden item's size may be zero.
      const least = item.hidden === true ? 0 : 1;
      checkWholeUnits("size.width", least, item.size.width);
      checkWholeUnits("size.height", least, item.size.height);
    } else if (item.hidden !== true) {
      throw new RangeError("A shown action needs a size");
    }
    if (keys.has(item.key)) {
      throw new RangeError("Action keys must be unique");
    }
    keys.add(item.key);
  }
  const visible = items.filter((item) => item.hidden !== true).filter(isSized);
  if (visible.filter((item) => item.role === "primary").length > 1) {
    throw new RangeError("An action group has at most one visible primary action");
  }
  return [
    ...visible.filter((item) => item.edge === "start"),
    ...visible.filter((item) => item.edge === undefined && item.role !== "primary"),
    ...visible.filter((item) => item.edge === undefined && item.role === "primary"),
    ...visible.filter((item) => item.edge === "end"),
  ];
}

// An entry along the layout axis: an action or the footer's middle slot.
interface Entry {
  readonly face: { x: number; y: number; width: number; height: number };
  readonly item?: ActionItem<unknown>;
  readonly outset?: { x: Span; y: Span };
}

function placeRow(
  context: {
    align: ActionFooterAlign;
    gap: number;
    middle?: ButtonSize;
    variant: ActionVariant;
    width: number;
  },
  actions: readonly ActionItem<unknown>[],
): Entry[] | undefined {
  const { align, gap, middle, variant, width } = context;
  const sized = (size: ButtonSize, x: number, item?: ActionItem<unknown>): Entry => ({
    face: { height: size.height, width: size.width, x, y: 0 },
    ...(item === undefined ? {} : { item }),
  });
  const edged = actions.some((item) => item.edge !== undefined);
  const centred =
    variant === "group" ||
    (middle === undefined &&
      !edged &&
      (actions.length <= 1 || align === "centre" || (align === "auto" && actions.length === 2)));
  let entries: Entry[];
  if (centred) {
    const total =
      actions.reduce((sum, item) => sum + item.size.width, 0) +
      Math.max(0, actions.length - 1) * gap;
    if (total > width) {
      return undefined;
    }
    let x = Math.floor((width - total) / 2);
    entries = actions.map((item) => {
      const entry = sized(item.size, x, item);
      x += item.size.width + gap;
      return entry;
    });
  } else {
    // Actions arrive in visual order (orderItems): the left run from the left edge, the right
    // run (an unedged primary, then end actions) ending at the right edge.
    const left = actions.filter(
      (item) => item.edge === "start" || (item.edge === undefined && item.role !== "primary"),
    ).length;
    const run = (items: readonly ActionItem<unknown>[], start: number) => {
      let x = start;
      return items.map((item) => {
        const entry = sized(item.size, x, item);
        x += item.size.width + gap;
        return entry;
      });
    };
    const right = actions.slice(left);
    const rightWidth =
      right.reduce((sum, item) => sum + item.size.width, 0) + Math.max(0, right.length - 1) * gap;
    entries = run(actions.slice(0, left), 0);
    if (middle !== undefined) {
      entries.push(sized(middle, Math.floor((width - middle.width) / 2)));
    }
    entries.push(...run(right, width - rightWidth));
    for (let index = 1; index < entries.length; index += 1) {
      const previous = entries[index - 1]!.face;
      if (entries[index]!.face.x - (previous.x + previous.width) < gap) {
        return undefined;
      }
    }
    if (entries.some(({ face }) => face.x < 0 || face.x + face.width > width)) {
      return undefined;
    }
  }
  const height = Math.max(0, ...entries.map(({ face }) => face.height));
  for (const { face } of entries) {
    face.y = Math.floor((height - face.height) / 2);
  }
  return entries;
}

function placeStack(
  context: {
    gap: number;
    middle?: ButtonSize;
    stackWidth: "content" | "fill";
    width: number;
  },
  actions: readonly ActionItem<unknown>[],
): Entry[] {
  const { gap, middle, stackWidth, width } = context;
  const widest = Math.max(0, ...actions.map((item) => item.size.width));
  const column = stackWidth === "fill" ? width : widest;
  if (widest > width || (middle !== undefined && middle.width > width)) {
    throw new RangeError("Action stack exceeds its room at full size");
  }
  const left = Math.floor((width - column) / 2);
  let y = 0;
  const entry = (size: ButtonSize, x: number, faceWidth: number, item?: ActionItem<unknown>) => {
    const placed: Entry = {
      face: { height: size.height, width: faceWidth, x, y },
      ...(item === undefined ? {} : { item }),
    };
    y += size.height + gap;
    return placed;
  };
  const entries: Entry[] = [];
  if (middle !== undefined) {
    entries.push(entry(middle, Math.floor((width - middle.width) / 2), middle.width));
  }
  for (const item of actions) {
    entries.push(
      item.locked === true
        ? entry(item.size, left + Math.floor((column - item.size.width) / 2), item.size.width, item)
        : entry(item.size, left, column, item),
    );
  }
  return entries;
}

// Clamps each pair of neighbours' outsets toward each other to their share of the space between
// their faces: the earlier takes the lower half, the later the odd unit.
function clampNeighbours(axis: ActionAxis, entries: readonly Entry[]): void {
  const along = axis === "row" ? "x" : "y";
  const length = axis === "row" ? "width" : "height";
  for (let index = 1; index < entries.length; index += 1) {
    const previous = entries[index - 1]!;
    const next = entries[index]!;
    const space = next.face[along] - (previous.face[along] + previous.face[length]);
    const share = Math.floor(space / 2);
    if (previous.outset !== undefined) {
      previous.outset[along].after = Math.min(previous.outset[along].after, share);
    }
    if (next.outset !== undefined) {
      next.outset[along].before = Math.min(next.outset[along].before, space - share);
    }
  }
}

// Cuts each pair of neighbouring actions' outsets toward each other at the whole-unit edge where
// the nearer face centre changes, a tie going to the earlier action; toward a middle slot it
// clamps as clampNeighbours does.
function routeNeighbours(axis: ActionAxis, entries: readonly Entry[]): void {
  const along = axis === "row" ? "x" : "y";
  const length = axis === "row" ? "width" : "height";
  for (let index = 1; index < entries.length; index += 1) {
    const previous = entries[index - 1]!;
    const next = entries[index]!;
    const end = previous.face[along] + previous.face[length];
    const start = next.face[along];
    const space = start - end;
    let edge = end + Math.floor(space / 2);
    if (previous.item !== undefined && next.item !== undefined) {
      // A unit cell [k, k + 1) is the earlier action's while its centre k + 1/2 is no nearer the
      // later face's centre, so the cut falls at floor(midpoint + 1/2).
      const centres =
        previous.face[along] + previous.face[length] / 2 + start + next.face[length] / 2;
      edge = Math.min(start, Math.max(end, Math.floor(centres / 2 + 1 / 2)));
    }
    if (previous.outset !== undefined) {
      previous.outset[along].after = Math.min(previous.outset[along].after, edge - end);
    }
    if (next.outset !== undefined) {
      next.outset[along].before = Math.min(next.outset[along].before, start - edge);
    }
  }
}

function projectFromOrigin(projection: ActionProjection, origin: Point): (rect: Rect) => Rect {
  return (rect) => projectRect(projection, { ...rect, x: rect.x + origin.x, y: rect.y + origin.y });
}

function outsetRect(outset: ActionOutset, face: Rect): Rect {
  return {
    height: face.height + outset.top + outset.bottom,
    width: face.width + outset.left + outset.right,
    x: face.x - outset.left,
    y: face.y - outset.top,
  };
}

function measuredOutset(face: Rect, bounds: Rect): ActionOutset {
  return {
    bottom: bounds.y + bounds.height - (face.y + face.height),
    left: face.x - bounds.x,
    right: bounds.x + bounds.width - (face.x + face.width),
    top: face.y - bounds.y,
  };
}

// Arranges actions as a row when they fit in context.width at full size, otherwise as a stack.
// Secondary actions keep the caller's order and the primary goes last: rightmost in a row, at the
// bottom of a stack. A sole visible action is centred, including in a footer without a middle
// slot, and so are two in a footer without a middle slot unless align is edges, and any count
// with align centre. In a footer, start actions come first and end actions last, and any visible
// edge pins the row's edges with align auto or edges. A stacked footer puts the middle slot first.
// At most one visible action is primary. Invalid input, align centre with a middle slot or a
// visible edge, a forced row that does not fit, or a stack wider than its room throws RangeError.
export function arrangeActions<K, T = never>(
  context: ActionGroupContext<K, T>,
  items: readonly ArrangeItem<K>[],
): ActionArrangement<K, T> {
  const {
    align = "auto",
    axis = "auto",
    middle,
    origin = { x: 0, y: 0 },
    press = HIT_RULE,
    pressOverlap = "clamp",
    project: projection = IDENTITY_PROJECTION,
    stackWidth = "content",
    variant = "group",
    width,
  } = context;
  checkWholeUnits("width", 0, width);
  checkWholeUnits("origin.x", Number.MIN_SAFE_INTEGER, origin.x);
  checkWholeUnits("origin.y", Number.MIN_SAFE_INTEGER, origin.y);
  if (axis !== "auto" && axis !== "row" && axis !== "stack") {
    throw new RangeError("Unknown action axis");
  }
  if (variant !== "group" && variant !== "footer") {
    throw new RangeError("Unknown action variant");
  }
  if (stackWidth !== "content" && stackWidth !== "fill") {
    throw new RangeError("Unknown stack width");
  }
  if (pressOverlap !== "clamp" && pressOverlap !== "nearest") {
    throw new RangeError("Unknown press overlap");
  }
  if (align !== "auto" && align !== "centre" && align !== "edges") {
    throw new RangeError("Unknown footer align");
  }
  if (context.align !== undefined && variant !== "footer") {
    throw new RangeError("Only a footer takes an align");
  }
  if (middle !== undefined) {
    if (variant !== "footer") {
      throw new RangeError("Only a footer has a middle slot");
    }
    checkWholeUnits("middle.width", 1, middle.width);
    checkWholeUnits("middle.height", 1, middle.height);
  }
  const gap = resolveGap(context.gap ?? "standard");
  validatePress(press);
  const ordered = orderItems(variant === "footer", items);
  if (
    align === "centre" &&
    (middle !== undefined || ordered.some((item) => item.edge !== undefined))
  ) {
    throw new RangeError("A centred footer takes no middle slot or action edges");
  }
  let placedAxis: ActionAxis = "row";
  let entries =
    axis === "stack"
      ? undefined
      : placeRow(
          { align, gap: gap.row, variant, width, ...(middle === undefined ? {} : { middle }) },
          ordered,
        );
  if (entries === undefined) {
    if (axis === "row") {
      throw new RangeError("Action row does not fit its room at full size");
    }
    placedAxis = "stack";
    entries = placeStack(
      { gap: gap.stack, stackWidth, width, ...(middle === undefined ? {} : { middle }) },
      ordered,
    );
  }
  const withOutsets = entries.map((entry) =>
    entry.item === undefined ? entry : { ...entry, outset: desiredOutset(press, entry.item.size) },
  );
  // The full press areas, kept with nearest overlap.
  const full = withOutsets.map(({ outset }) =>
    outset === undefined ? undefined : { x: { ...outset.x }, y: { ...outset.y } },
  );
  if (pressOverlap === "nearest") {
    routeNeighbours(placedAxis, withOutsets);
  } else {
    clampNeighbours(placedAxis, withOutsets);
  }
  const height =
    placedAxis === "row"
      ? Math.max(0, ...withOutsets.map(({ face }) => face.height))
      : withOutsets.reduce((sum, { face }) => sum + face.height, 0) +
        Math.max(0, withOutsets.length - 1) * gap.stack;
  const project = projectFromOrigin(projection, origin);
  const placed = new Map<K, PlacedAction<K, T>>();
  let middleRect: Rect | undefined;
  for (const [index, entry] of withOutsets.entries()) {
    const face = project(entry.face);
    if (entry.item === undefined) {
      middleRect = face;
      continue;
    }
    const taken = project(outsetRect(outsetSides(entry.outset!), entry.face));
    const pressRect =
      pressOverlap === "nearest"
        ? project(outsetRect(outsetSides(full[index]!), entry.face))
        : taken;
    const item = entry.item as ActionItem<K>;
    placed.set(item.key, {
      face,
      hidden: false,
      key: item.key,
      order: placed.size,
      outset: measuredOutset(face, taken),
      press: pressRect,
      role: item.role,
      ...(context.placeText === undefined ? {} : { text: context.placeText(face, item) }),
    });
  }
  return {
    actions: items.map(
      (item) => placed.get(item.key) ?? { hidden: true, key: item.key, role: item.role },
    ),
    axis: placedAxis,
    gap,
    group: project({ height, width, x: 0, y: 0 }),
    ...(middleRect === undefined ? {} : { middle: middleRect }),
    pressOverlap,
    variant,
  };
}

// The action a press at point lands on: of the visible actions whose press area takes it in,
// the one whose face centre is nearest, the earlier in the caller's order on a tie (hitAreas
// pressedArea). Point is in the arrangement's projected space. A grid's arrangement works alike.
export function pressedAction<K, T>(
  arrangement: Pick<ActionArrangement<K, T>, "actions">,
  point: Point,
): K | undefined {
  return pressedArea(
    arrangement.actions.flatMap((action) =>
      action.hidden ? [] : [{ art: action.face, hit: action.press, key: action.key }],
    ),
    point,
  );
}

// Action grids: rows of columns, one gap rule. The grid's cells share one width: the widest face
// (content) or the room split evenly (fill). Row-fill shares each multi-action row
// independently by its actual minima. Visible actions fill the rows in visual order,
// secondary actions first and the primary last; a short last row is a centred row of its faces,
// so a sole action is centred. A grid that does not fit its room at full size takes fewer columns,
// down to one. Rows are the stacked gap apart and columns the row gap apart; a face is centred
// in its row's height, the odd unit below, and a locked face in its cell, the odd unit right.
// Press areas clamp toward every neighbour along and between rows by the rule separatePressAreas
// applies between groups.

type ActionCellWidth = "content" | "fill" | "row-fill";

export interface ActionGridContext<K = unknown, T = never> {
  // The room across, in whole units.
  readonly width: number;
  // The most columns, at least 1.
  readonly columns: number;
  readonly cellWidth?: ActionCellWidth;
  readonly gap?: ActionGapSelection;
  readonly origin?: Point;
  readonly press?: ActionPress;
  readonly pressOverlap?: ActionPressOverlap;
  readonly project?: ActionProjection;
  readonly placeText?: (face: Rect, item: ActionItem<K>) => T;
}

export interface ActionGridArrangement<K, T = never> {
  // In the caller's order.
  readonly actions: readonly (HiddenAction<K> | PlacedAction<K, T>)[];
  readonly axis: "grid";
  // The columns placed, at most context.columns.
  readonly columns: number;
  readonly gap: ActionGap;
  readonly group: Rect;
  readonly pressOverlap: ActionPressOverlap;
  readonly rows: number;
}

// The outsets of a face toward each side, before clamping across members. Faces and outsets are
// in the members' one space.
interface Region {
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
function separateRegions(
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
      let cut = share;
      if (mode === "nearest") {
        // A unit cell [k, k + 1) is the earlier face's while its centre is no nearer the later
        // face's centre, so the cut falls at floor(midpoint + 1/2), held to the space.
        const end = earlier.face[along] + earlier.face[length];
        const centres =
          earlier.face[along] +
          earlier.face[length] / 2 +
          later.face[along] +
          later.face[length] / 2;
        cut = Math.min(space, Math.max(0, Math.floor(centres / 2 + 1 / 2) - end));
      }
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

function outsetSides(spans: { x: Span; y: Span }): { -readonly [S in keyof ActionOutset]: number } {
  return { bottom: spans.y.after, left: spans.x.before, right: spans.x.after, top: spans.y.before };
}

// Each visible face's place for columns, or undefined when they do not fit width.
function placeGrid(
  context: { cellWidth: ActionCellWidth; columns: number; gap: ActionGap; width: number },
  actions: readonly ActionItem<unknown>[],
): { faces: Rect[]; height: number; rows: number } | undefined {
  const { cellWidth, columns, gap, width } = context;
  const rowFill = cellWidth === "row-fill";
  const widest = Math.max(0, ...actions.map((item) => item.size.width));
  const cell =
    cellWidth === "fill" ? Math.floor((width - (columns - 1) * gap.row) / columns) : widest;
  const span = columns * cell + (columns - 1) * gap.row;
  if (!rowFill && (widest > cell || span > width)) {
    return undefined;
  }
  const faces: Rect[] = [];
  let y = 0;
  let rows = 0;
  for (let start = 0; start < actions.length; start += columns) {
    const row = actions.slice(start, start + columns);
    const minima = row.map((item) => item.size.width);
    const cells =
      rowFill && row.length > 1
        ? allocateActionRowWidths({ gap: gap.row, width }, minima)
        : minima.map((minimum) => (rowFill ? minimum : cell));
    if (cells === undefined) {
      return undefined;
    }
    const widths = row.map((item, index) =>
      item.locked === true ? item.size.width : cells[index]!,
    );
    const tracks = row.length === columns || rowFill ? cells : widths;
    const rowSpan = tracks.reduce((sum, track) => sum + track, 0) + (row.length - 1) * gap.row;
    if (rowFill && rowSpan > width) {
      return undefined;
    }
    const height = Math.max(...row.map((item) => item.size.height));
    let x = Math.floor((width - rowSpan) / 2);
    for (const [index, item] of row.entries()) {
      const offset = Math.floor((tracks[index]! - widths[index]!) / 2);
      faces.push({
        height: item.size.height,
        width: widths[index]!,
        x: x + offset,
        y: y + Math.floor((height - item.size.height) / 2),
      });
      x += tracks[index]! + gap.row;
    }
    y += height + gap.stack;
    rows += 1;
  }
  return { faces, height: Math.max(0, y - gap.stack), rows };
}

// Arranges actions in rows of at most context.columns. Invalid input, or a single column wider
// than its room, throws RangeError.
export function arrangeActionGrid<K, T = never>(
  context: ActionGridContext<K, T>,
  items: readonly ArrangeItem<K>[],
): ActionGridArrangement<K, T> {
  const {
    cellWidth = "content",
    columns,
    origin = { x: 0, y: 0 },
    press = HIT_RULE,
    pressOverlap = "clamp",
    project: projection = IDENTITY_PROJECTION,
    width,
  } = context;
  checkWholeUnits("width", 0, width);
  checkWholeUnits("columns", 1, columns);
  checkWholeUnits("origin.x", Number.MIN_SAFE_INTEGER, origin.x);
  checkWholeUnits("origin.y", Number.MIN_SAFE_INTEGER, origin.y);
  if (cellWidth !== "content" && cellWidth !== "fill" && cellWidth !== "row-fill") {
    throw new RangeError("Unknown cell width");
  }
  if (pressOverlap !== "clamp" && pressOverlap !== "nearest") {
    throw new RangeError("Unknown press overlap");
  }
  const gap = resolveGap(context.gap ?? "standard");
  validatePress(press);
  const ordered = orderItems(false, items);
  let used = Math.max(1, Math.min(columns, ordered.length));
  let fitted = placeGrid({ cellWidth, columns: used, gap, width }, ordered);
  while (fitted === undefined && used > 1) {
    used -= 1;
    fitted = placeGrid({ cellWidth, columns: used, gap, width }, ordered);
  }
  if (fitted === undefined) {
    throw new RangeError("Action grid exceeds its room at full size");
  }
  const placed = fitted;
  const regions: Region[] = ordered.map((item, index) => {
    const spans = desiredOutset(press, item.size);
    return {
      drawn: outsetSides(spans),
      face: placed.faces[index]!,
      member: 0,
      press: outsetSides(spans),
    };
  });
  separateRegions(pressOverlap, () => true, regions);
  const project = projectFromOrigin(projection, origin);
  const actions = new Map<K, PlacedAction<K, T>>();
  for (const [index, item] of ordered.entries()) {
    const region = regions[index]!;
    const face = project(region.face);
    const taken = project(outsetRect(region.drawn, region.face));
    actions.set(item.key, {
      face,
      hidden: false,
      key: item.key,
      order: index,
      outset: measuredOutset(face, taken),
      press: project(outsetRect(region.press, region.face)),
      role: item.role,
      ...(context.placeText === undefined ? {} : { text: context.placeText(face, item) }),
    });
  }
  return {
    actions: items.map(
      (item) => actions.get(item.key) ?? { hidden: true, key: item.key, role: item.role },
    ),
    axis: "grid",
    columns: used,
    gap,
    group: project({ height: placed.height, width, x: 0, y: 0 }),
    pressOverlap,
    rows: placed.rows,
  };
}

// A member of shared press clamping: an action group's or grid's arrangement, or a box that is its
// own press target, such as a form row. Members share one space: arrange each at its origin in it,
// with the same projection.
export type PressMember<K = unknown, T = unknown> =
  ActionArrangement<K, T> | ActionGridArrangement<K, T> | Rect;

// Clamps the press areas of neighbouring members toward each other, so press areas from different
// groups, and between a group and a box, meet without overlap: each takes its share of the space
// between two faces (the earlier the lower half, the later the odd unit), as within one group. A
// box keeps its own area. Within a member nothing changes, so nearest overlap keeps routing its own
// actions. Faces of two members that overlap, such as content scrolled under a footer, stay as
// they are. Returns the members in order, each arrangement with clamped outsets and press areas.
export function separatePressAreas<const M extends readonly PressMember[]>(members: M): M {
  const regions: Region[] = [];
  const placed: (PlacedAction<unknown, unknown> | undefined)[] = [];
  for (const [member, entry] of members.entries()) {
    if (!("actions" in entry)) {
      regions.push({
        drawn: { bottom: 0, left: 0, right: 0, top: 0 },
        face: entry,
        member,
        press: { bottom: 0, left: 0, right: 0, top: 0 },
      });
      placed.push(undefined);
      continue;
    }
    for (const action of entry.actions) {
      if (action.hidden) {
        continue;
      }
      const { face, press } = action;
      regions.push({
        drawn: { ...action.outset },
        face,
        member,
        press: {
          bottom: press.y + press.height - (face.y + face.height),
          left: face.x - press.x,
          right: press.x + press.width - (face.x + face.width),
          top: face.y - press.y,
        },
      });
      placed.push(action);
    }
  }
  separateRegions("clamp", (a, b) => a.member !== b.member, regions);
  const clamped = new Map<PlacedAction<unknown, unknown>, PlacedAction<unknown, unknown>>();
  for (const [index, region] of regions.entries()) {
    const action = placed[index];
    if (action === undefined) {
      continue;
    }
    const { drawn, face, press } = region;
    clamped.set(action, {
      ...action,
      outset: { ...drawn },
      press: {
        height: face.height + press.top + press.bottom,
        width: face.width + press.left + press.right,
        x: face.x - press.left,
        y: face.y - press.top,
      },
    });
  }
  return members.map((entry) =>
    "actions" in entry
      ? {
          ...entry,
          actions: entry.actions.map((action) => (action.hidden ? action : clamped.get(action)!)),
        }
      : entry,
  ) as unknown as M;
}
