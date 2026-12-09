import type { Rect } from "../../../../rect.ts";
import {
  type ActionArrangement,
  type ActionEdge,
  type ActionGapSelection,
  type ActionGridArrangement,
  type ActionGridContext,
  type ActionGroupContext,
  arrangeActionGrid,
  arrangeActions,
  type PlacedAction,
  type PressMember,
  rowWidth,
  separatePressAreas,
} from "../../../../ui/actions/actionGroup.ts";
import type { ButtonRole, ButtonSize } from "../../../../ui/actions/buttonLayout.ts";
import { frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { layoutBorderBoxSize } from "../layoutSize.ts";
import { readUnit } from "../viewUnits.ts";
import { placedBoxes } from "./placedRows.ts";

// The HTML action group (actionGroup.css): the group element holds the game's action elements as
// direct children and places each one by the pure arrangement, in base px times --ui-unit, or
// with a projection in whole CSS px on the game's grid (--ui-action-length: 1px). Layout
// boxes equal the faces. Each action's press area is its ::before, outset by the arranged press
// outsets, so it takes presses as the action without changing layout. A clipping ancestor (an
// overflow scroller) clips the outsets that reach past it. The group owns its children's order:
// each arrange puts them in screen order (screenOrder), so focus order follows what shows whatever
// order the game appended them in. Identities stay the caller's; hidden elements take no space
// and no focus stop. A press context (createPressContext) clamps the press areas of neighbouring
// groups, and of a group and a form row, toward each other.

export const ACTION_GROUP_CLASS = "ui-action-group";
export const ACTION_CLASS = "ui-action";
export const ACTION_MIDDLE_CLASS = "ui-action-middle";
export const ACTION_MEASURING_ATTRIBUTE = "data-ui-action-measuring";
export const ACTION_PROJECTED_ATTRIBUTE = "data-ui-action-projected";

const BOX = ["x", "y", "width", "height"] as const;
const SIDES = ["top", "right", "bottom", "left"] as const;
const PROPERTIES = [
  ...BOX.map((field) => `--ui-action-${field}`),
  ...SIDES.map((side) => `--ui-action-outset-${side}`),
];

export interface DomAction {
  // A direct child of the group element. Its hidden attribute hides the action.
  readonly element: HTMLElement;
  readonly role: ButtonRole;
  // The face's size in whole base px, from data or measure().
  readonly size: ButtonSize;
  // The footer edge the action sits at; footer only (arrangeActions).
  readonly edge?: ActionEdge;
  readonly locked?: boolean;
}

// What the arrangements take: a DomAction whose size may be left out while it is hidden, or be
// zero there, as measure() gives an element without a layout box. A shown action without a size
// throws.
export type ArrangeAction = Omit<DomAction, "size"> & { readonly size?: ButtonSize | undefined };

// The pure context less text placement. The footer's middle slot is a direct child the game
// supplies, such as a pager. Without project the DOM places in base px from the group's corner.
// With project, origin is the group's corner in the game's units and the arrangement is in the
// projection's space, written in whole CSS px from the group's projected corner (group.x and
// group.y), where the game places the element. origin takes project.
export type DomActionGroupContext = Omit<
  ActionGroupContext<HTMLElement>,
  "middle" | "placeText"
> & {
  // Exact horizontal centre in the group's base px, for an unprojected centred footer row.
  readonly footerCenterX?: number;
  readonly middle?: { readonly element: HTMLElement; readonly size: ButtonSize };
};

// The pure grid context less text placement, with origin and project as for a group.
export type DomActionGridContext = Omit<ActionGridContext<HTMLElement>, "placeText">;

export interface ActionGroupView {
  readonly element: HTMLElement;
  // Places the actions and returns the arrangement keyed by element. Throws, before any change,
  // on invalid input or an element that is not a direct child.
  arrange(
    context: DomActionGroupContext,
    actions: readonly ArrangeAction[],
  ): ActionArrangement<HTMLElement>;
  // Places the actions in rows of columns (arrangeActionGrid), as arrange does.
  arrangeGrid(
    context: DomActionGridContext,
    actions: readonly ArrangeAction[],
  ): ActionGridArrangement<HTMLElement>;
  // Each element's natural border-box size in whole base px, rounded up, measured at max-content
  // in layout space with the group's placement suspended; zero for an element without a layout
  // box, such as a hidden one. Measure after fonts load and labels change.
  measure(elements: readonly HTMLElement[]): ButtonSize[];
  // Removes the group's marks from the actions it placed. The elements stay where they are.
  dispose(): void;
}

function clear(element: HTMLElement): void {
  element.classList.remove(ACTION_CLASS, ACTION_MIDDLE_CLASS);
  for (const name of PROPERTIES) {
    element.style.removeProperty(name);
  }
}

// A rect's properties from the group's corner: (0, 0) unprojected, its projected corner otherwise.
function box(rect: Rect, corner: { readonly x: number; readonly y: number }) {
  const local = { ...rect, x: rect.x - corner.x, y: rect.y - corner.y };
  return Object.fromEntries(BOX.map((field) => [`--ui-action-${field}`, local[field]]));
}

type Arranged = ActionArrangement<HTMLElement> | ActionGridArrangement<HTMLElement>;

function writeOutsets(arrangement: Arranged): void {
  for (const action of arrangement.actions) {
    if (!action.hidden) {
      writeLayoutProperties(
        Object.fromEntries(
          SIDES.map((side) => [`--ui-action-outset-${side}`, action.outset[side]]),
        ),
        action.key,
      );
    }
  }
}

// The arranged elements in screen order: visible actions in visual order (a row left to right, a
// stack top to bottom, a grid row by row and then left to right), a footer's middle slot at its
// place among them (after the actions that start before it along the axis, so first in a stack),
// and each hidden action right after the visible action before it in the caller's order, or
// first when none is.
function screenOrder(arrangement: Arranged, middle?: HTMLElement): HTMLElement[] {
  const placed = arrangement.actions
    .filter((action): action is PlacedAction<HTMLElement> => !action.hidden)
    .sort((a, b) => a.order - b.order);
  const shown = placed.map((action) => action.key);
  if (middle !== undefined && "middle" in arrangement && arrangement.middle !== undefined) {
    const along = arrangement.axis === "stack" ? "y" : "x";
    const slot = arrangement.middle;
    shown.splice(placed.filter(({ face }) => face[along] < slot[along]).length, 0, middle);
  }
  const following = new Map<HTMLElement | undefined, HTMLElement[]>();
  let previous: HTMLElement | undefined;
  for (const action of arrangement.actions) {
    if (action.hidden) {
      following.set(previous, [...(following.get(previous) ?? []), action.key]);
    } else {
      previous = action.key;
    }
  }
  return [
    ...(following.get(undefined) ?? []),
    ...shown.flatMap((key) => [key, ...(following.get(key) ?? [])]),
  ];
}

// The indices of a longest subsequence of values that increases, as a set.
function longestIncreasing(values: readonly { index: number; value: number }[]): Set<number> {
  const length: number[] = [];
  const before: number[] = [];
  for (const [at, { value }] of values.entries()) {
    length[at] = 1;
    before[at] = -1;
    for (let earlier = 0; earlier < at; earlier += 1) {
      if (values[earlier]!.value < value && length[earlier]! + 1 > length[at]!) {
        length[at] = length[earlier]! + 1;
        before[at] = earlier;
      }
    }
  }
  const kept = new Set<number>();
  let at = length.indexOf(Math.max(0, ...length));
  while (at >= 0) {
    kept.add(values[at]!.index);
    at = before[at]!;
  }
  return kept;
}

// Puts order's elements, children of parent, in that order relative to each other, moving as few
// as possible: a parent already in order changes nothing. Other child nodes stay where they are.
// The child holding focus (or a descendant that does) never moves, and the others move around it,
// so it keeps focus. Each move uses moveBefore where the browser has it, which keeps a moved
// element's state such as a running transition, and insertBefore otherwise.
function reorder(parent: HTMLElement, order: readonly HTMLElement[]): void {
  const position = new Map<Node, number>([...parent.childNodes].map((node, at) => [node, at]));
  const values = order.map((child, index) => ({ index, value: position.get(child)! }));
  const active = parent.ownerDocument.activeElement;
  const focused = order.findIndex((child) => active !== null && child.contains(active));
  let kept: Set<number>;
  if (focused < 0) {
    kept = longestIncreasing(values);
  } else {
    const fixed = values[focused]!.value;
    kept = new Set([
      ...longestIncreasing(values.slice(0, focused).filter(({ value }) => value < fixed)),
      focused,
      ...longestIncreasing(values.slice(focused + 1).filter(({ value }) => value > fixed)),
    ]);
  }
  if (kept.size === order.length) {
    return;
  }
  const move = (parent as Partial<Pick<HTMLElement, "moveBefore">>).moveBefore;
  const first = parent.childNodes[Math.min(...values.map(({ value }) => value))] ?? null;
  for (const [index, child] of order.entries()) {
    if (kept.has(index)) {
      continue;
    }
    const reference = index === 0 ? first : order[index - 1]!.nextSibling;
    if (reference === child) {
      continue;
    }
    if (move === undefined) {
      parent.insertBefore(child, reference);
    } else {
      move.call(parent, child, reference);
    }
  }
}

// What a press context needs of a group: its own last arrangement, whether it is in a
// projection's space, and its context.
interface GroupState {
  arranged?: Arranged;
  context?: PressContext;
  disposed?: true;
  // The group's one live fit binding (bindActionGroupFit), which its disposal ends.
  fit?: ActionGroupFit;
  projected?: boolean;
}

// By the group's element, so a view that wraps a group (a modal frame's footer) is the group.
const groupStates = new WeakMap<HTMLElement, GroupState>();

function checkOrigin(context: { readonly origin?: unknown; readonly project?: unknown }): void {
  if (context.origin !== undefined && context.project === undefined) {
    throw new RangeError("An action group's origin takes a projection");
  }
}

function centerFooter(
  context: DomActionGroupContext,
  arrangement: ActionArrangement<HTMLElement>,
  actions: readonly ArrangeAction[],
): ActionArrangement<HTMLElement> {
  const { align, footerCenterX, middle, project } = context;
  if (
    footerCenterX === undefined ||
    project !== undefined ||
    middle !== undefined ||
    arrangement.variant !== "footer" ||
    arrangement.axis !== "row"
  ) {
    return arrangement;
  }
  const visible = actions.filter(({ element }) => !element.hidden);
  if (
    visible.length === 0 ||
    visible.length > (align === "edges" ? 1 : 2) ||
    visible.some(({ edge }) => edge !== undefined)
  ) {
    return arrangement;
  }
  const faces = arrangement.actions.flatMap((action) => (action.hidden ? [] : [action.face]));
  const left = Math.min(...faces.map(({ x }) => x));
  const right = Math.max(...faces.map(({ width, x }) => x + width));
  const offset = footerCenterX - (left + right) / 2;
  if (offset === 0) {
    return arrangement;
  }
  return {
    ...arrangement,
    actions: arrangement.actions.map((action) =>
      action.hidden
        ? action
        : {
            ...action,
            face: { ...action.face, x: action.face.x + offset },
            press: { ...action.press, x: action.press.x + offset },
          },
    ),
  };
}

export function createActionGroup(
  document: Document,
  options: { readonly className?: string } = {},
): ActionGroupView {
  const element = document.createElement("div");
  element.className = options.className ?? "";
  element.classList.add(ACTION_GROUP_CLASS);
  const marked = new Set<HTMLElement>();
  let disposed = false;
  const assertLive = () => {
    if (disposed) {
      throw new Error("Action group has been disposed");
    }
  };
  const state: GroupState = {};
  const children = (actions: readonly ArrangeAction[], middle?: HTMLElement) => {
    for (const child of [...actions.map((action) => action.element), middle]) {
      if (child !== undefined && child.parentElement !== element) {
        throw new RangeError("Actions and the middle slot must be direct children of the group");
      }
    }
    return actions.map((action) => ({
      hidden: action.element.hidden !== false,
      key: action.element,
      role: action.role,
      size: action.size,
      ...(action.edge === undefined ? {} : { edge: action.edge }),
      ...(action.locked === undefined ? {} : { locked: action.locked }),
    }));
  };
  const place = (
    arrangement: Arranged,
    actions: readonly ArrangeAction[],
    projected: boolean,
    middle?: { readonly element: HTMLElement },
  ) => {
    const corner = arrangement.group;
    const current = new Set(actions.map((action) => action.element));
    if (middle !== undefined) {
      current.add(middle.element);
    }
    for (const previous of marked) {
      if (!current.has(previous)) {
        clear(previous);
        marked.delete(previous);
      }
    }
    writeLayoutProperties(
      {
        "--ui-action-group-height": arrangement.group.height,
        "--ui-action-group-width": arrangement.group.width,
      },
      element,
    );
    element.setAttribute("data-ui-action-axis", arrangement.axis);
    element.setAttribute(
      "data-ui-action-variant",
      "variant" in arrangement ? arrangement.variant : "group",
    );
    element.setAttribute("data-ui-action-gap", arrangement.gap.name);
    element.toggleAttribute(ACTION_PROJECTED_ATTRIBUTE, projected);
    for (const action of arrangement.actions) {
      const child = action.key;
      marked.add(child);
      child.classList.add(ACTION_CLASS);
      if (action.hidden) {
        for (const name of PROPERTIES) {
          child.style.removeProperty(name);
        }
        continue;
      }
      writeLayoutProperties(
        {
          ...box(action.face, corner),
          ...Object.fromEntries(
            SIDES.map((side) => [`--ui-action-outset-${side}`, action.outset[side]]),
          ),
        },
        child,
      );
    }
    if (middle !== undefined && "middle" in arrangement && arrangement.middle !== undefined) {
      marked.add(middle.element);
      middle.element.classList.add(ACTION_MIDDLE_CLASS);
      writeLayoutProperties(box(arrangement.middle, corner), middle.element);
    }
    reorder(element, screenOrder(arrangement, middle?.element));
    state.arranged = arrangement;
    state.projected = projected;
    state.context?.apply();
  };
  const view: ActionGroupView = {
    arrange(context, actions) {
      assertLive();
      checkOrigin(context);
      const { footerCenterX, middle, ...rest } = context;
      if (footerCenterX !== undefined && !Number.isFinite(footerCenterX)) {
        throw new RangeError("An action footer's centre must be finite");
      }
      const items = children(actions, middle?.element);
      const arrangement = centerFooter(
        context,
        arrangeActions(
          { ...rest, ...(middle === undefined ? {} : { middle: middle.size }) },
          items,
        ),
        actions,
      );
      place(arrangement, actions, context.project !== undefined, middle);
      return arrangement;
    },
    arrangeGrid(context, actions) {
      assertLive();
      checkOrigin(context);
      const arrangement = arrangeActionGrid(context, children(actions));
      place(arrangement, actions, context.project !== undefined);
      return arrangement;
    },
    dispose() {
      if (disposed) {
        return;
      }
      state.fit?.dispose();
      state.context?.remove(view);
      state.disposed = true;
      delete state.arranged;
      disposed = true;
      for (const child of marked) {
        clear(child);
      }
      marked.clear();
    },
    element,
    measure(elements) {
      assertLive();
      const unit = readUnit(element);
      element.setAttribute(ACTION_MEASURING_ATTRIBUTE, "");
      try {
        return elements.map((child) => {
          const { height, width } = layoutBorderBoxSize(child);
          // A rounding allowance keeps an exact length from rounding up a whole unit.
          const whole = (length: number) => Math.max(0, Math.ceil(length / unit - 1e-6));
          return { height: whole(height), width: whole(width) };
        });
      } finally {
        element.removeAttribute(ACTION_MEASURING_ATTRIBUTE);
      }
    },
  };
  groupStates.set(element, state);
  return view;
}

// One action a fitted group measures and places: a direct child of the group, with its role and
// optional footer edge and lock as for arrange. The face's size is measure's natural border box,
// in whole base px at max-content (the element itself by default, or a part of it such as its
// native button), or size when the caller gives one. A hidden action is not measured.
export interface FitAction {
  readonly element: HTMLElement;
  readonly role: ButtonRole;
  readonly edge?: ActionEdge;
  readonly locked?: boolean;
  readonly measure?: HTMLElement;
  readonly size?: ButtonSize;
}

// The caller's own arrangement of the measured faces: their axis, gap and sizes in the actions'
// order (hidden ones included). Each left undefined keeps the context's or the measured value.
export interface ActionFitAdjustment {
  readonly axis?: "auto" | "row" | "stack";
  readonly gap?: ActionGapSelection;
  readonly sizes?: readonly (ButtonSize | undefined)[];
}

export interface ActionGroupFitOptions {
  // The caller's arrangement from each face's size (undefined for a hidden action), the room and
  // heightAt, which measures action index's face height in whole base px at width, its label
  // wrapping there.
  readonly adjust?: (
    measured: readonly (ButtonSize | undefined)[],
    room: number,
    heightAt: (index: number, width: number) => number,
  ) => ActionFitAdjustment;
  // The arrangement context less its width, read at each fit, such as a footer with its middle slot.
  readonly context?: () => Omit<DomActionGroupContext, "width">;
  // Window events, besides resize, after which the group fits again, such as a view scale change.
  readonly events?: readonly string[];
  // A grid's context less its width, read at each fit. While it gives one the actions take
  // arrangeGrid at the whole room.
  readonly grid?: () => Omit<DomActionGridContext, "width"> | undefined;
  // The room across in whole base px: the parent's content width ("content", the default), its
  // width with padding ("padding"), or the caller's from the shown faces' sizes.
  readonly room?: "content" | "padding" | ((shown: readonly ButtonSize[]) => number);
  // Whether the group is on screen to measure; a group whose parent has no layout box never is.
  readonly shown?: () => boolean;
  // How wide the group is. "room" (the default) takes the whole room, so a sole action or pair is
  // centred in it. "row" is as wide as its row of faces and gaps, at most the room, and the whole
  // room with a middle slot or a shown edge; a group whose context forces axis "row" is as wide as
  // its row whatever the room.
  readonly width?: "room" | "row";
  // Whether a shown face wider than the room takes the room across, at the height it measures
  // there, its label wrapping; otherwise the group takes the face's width.
  readonly wrap?: boolean;
}

export interface ActionGroupFit {
  // Measures and arranges the actions now. Undefined, changing nothing, while the group is not
  // shown or a shown face measures empty (not laid out yet).
  fit(): ActionArrangement<HTMLElement> | ActionGridArrangement<HTMLElement> | undefined;
  // Removes every listener the binding added: window resize and options.events, the font and
  // hidden refits. The group and its placement stay. The group's disposal also calls it.
  dispose(): void;
}

const pixels = (value: string) => Number.parseFloat(value) || 0;

// The parent's room across in whole base px at unit, with a rounding allowance so an exact length
// keeps its last unit.
function parentRoom(padding: "content" | "padding", unit: number, parent: HTMLElement): number {
  const style = parent.ownerDocument.defaultView!.getComputedStyle(parent);
  const inner =
    padding === "padding"
      ? parent.clientWidth
      : parent.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight);
  return Math.max(0, Math.floor(inner / unit + 1e-6));
}

// A face to wrap: an action's element, the part of it measured (the element by default) and its
// size in whole base px, undefined while the action is hidden.
export interface WrapFace {
  readonly element: HTMLElement;
  readonly measure?: HTMLElement | undefined;
  readonly size?: ButtonSize | undefined;
}

// face's height in whole base px at width, as group measures it (its measure()) with the face held
// at width, its label wrapping there.
function heightAt(
  group: Pick<ActionGroupView, "element" | "measure">,
  width: number,
  face: Omit<WrapFace, "size">,
): number {
  const { style } = face.element;
  const before = [style.getPropertyValue("width"), style.getPropertyPriority("width")] as const;
  style.setProperty("width", `${width * readUnit(group.element)}px`, "important");
  try {
    return Math.max(1, group.measure([face.measure ?? face.element])[0]!.height);
  } finally {
    if (before[0] === "") {
      style.removeProperty("width");
    } else {
      style.setProperty("width", ...before);
    }
  }
}

// The faces at most room across, in their order: a shown face wider than room takes room across at
// the height group measures it there, its label wrapping; every other face keeps its size. The
// faces are group's direct children, measured by its measure(), so a view whose measure() shows
// the group first, such as a modal frame's footer, measures them before its first layout. This is
// bindActionGroupFit's wrap, for a caller that arranges the group itself at a room it knows, such
// as a dialogue panel's paging row.
export function wrapFaces<F extends WrapFace>(
  group: Pick<ActionGroupView, "element" | "measure">,
  room: number,
  faces: readonly F[],
): F[] {
  return faces.map((face) =>
    face.size !== undefined && face.size.width > room
      ? { ...face, size: { height: heightAt(group, room, face), width: room } }
      : face,
  );
}

// The faces' sizes in whole base px as bindActionGroupFit measures them, in actions' order: a shown
// action's size where it gives one, else its measure's (or element's) natural border box at
// max-content from group's measure(), and undefined for a hidden action.
export function measureFitActions(
  group: Pick<ActionGroupView, "measure">,
  actions: readonly FitAction[],
): (ButtonSize | undefined)[] {
  const hidden = actions.map((action) => action.element.hidden !== false);
  const unmeasured = actions.flatMap((action, index) =>
    hidden[index] || action.size !== undefined ? [] : [index],
  );
  const sizes = group.measure(
    unmeasured.map((index) => actions[index]!.measure ?? actions[index]!.element),
  );
  return actions.map((action, index) =>
    hidden[index] ? undefined : (action.size ?? sizes[unmeasured.indexOf(index)]!),
  );
}

// Fits group to its room: measures the shown faces, takes the room from the parent (or the
// caller), lets the caller adjust the arrangement, and arranges or arranges as a grid; then again
// on each window resize and options.events, each time the document's fonts finish loading
// (document.fonts loadingdone), and after a change in or over the group (watchRefits), such as an
// action or the group shown or hidden or a label changed. actions() lists the actions in the
// caller's order at each fit. The caller fits it after other changes to its room, such as a class
// that shows it. Bind once per group, for the group's life: a group holds one live binding, and a
// second throws until the first is disposed.
export function bindActionGroupFit(
  options: ActionGroupFitOptions,
  group: ActionGroupView,
  actions: () => readonly FitAction[],
): ActionGroupFit {
  const { element } = group;
  const state = groupStates.get(element);
  if (state?.disposed === true) {
    throw new Error("Action group has been disposed");
  }
  if (state?.fit !== undefined) {
    throw new Error("An action group takes one fit binding");
  }
  const document = element.ownerDocument;
  let disposed = false;
  const fit = () => {
    const parent = element.parentElement;
    if (
      disposed ||
      parent === null ||
      parent.getClientRects().length === 0 ||
      options.shown?.() === false
    ) {
      return undefined;
    }
    const current = actions();
    const hidden = current.map((action) => action.element.hidden !== false);
    const measured = measureFitActions(group, current);
    const shown = measured.filter((size): size is ButtonSize => size !== undefined);
    if (shown.some(({ height, width }) => height === 0 || width === 0)) {
      return undefined;
    }
    const unit = readUnit(element);
    const room =
      typeof options.room === "function"
        ? options.room(shown)
        : parentRoom(options.room ?? "content", unit, parent);
    const wrapped =
      options.wrap === true
        ? wrapFaces(
            group,
            room,
            current.map((action, index) => ({ ...action, size: measured[index] })),
          ).map(({ size }) => size)
        : measured;
    const adjusted = options.adjust?.(wrapped, room, (index, width) =>
      heightAt(group, width, current[index]!),
    );
    const faces = current.map((_, index) =>
      hidden[index] ? undefined : (adjusted?.sizes?.[index] ?? wrapped[index]),
    );
    const placed = current.map((action, index) => ({
      element: action.element,
      role: action.role,
      size: faces[index],
      ...(action.edge === undefined ? {} : { edge: action.edge }),
      ...(action.locked === undefined ? {} : { locked: action.locked }),
    }));
    const visible = faces.filter((size): size is ButtonSize => size !== undefined);
    const widest = Math.max(0, ...visible.map((size) => size.width));
    const grid = options.grid?.();
    if (grid !== undefined) {
      return group.arrangeGrid(
        {
          ...grid,
          ...(adjusted?.gap === undefined ? {} : { gap: adjusted.gap }),
          width: Math.max(widest, room),
        },
        placed,
      );
    }
    const context = {
      ...options.context?.(),
      ...(adjusted?.axis === undefined ? {} : { axis: adjusted.axis }),
      ...(adjusted?.gap === undefined ? {} : { gap: adjusted.gap }),
    };
    const row = rowWidth(
      context.gap,
      visible.map(({ width }) => width),
    );
    const middle = context.middle?.size.width ?? 0;
    const fills =
      options.width !== "row" ||
      context.middle !== undefined ||
      current.some((action, index) => action.edge !== undefined && !hidden[index]);
    const width =
      options.width === "row" && context.axis === "row"
        ? row
        : fills
          ? Math.max(widest, middle, room)
          : Math.max(widest, Math.min(row, room));
    return group.arrange({ ...context, width }, placed);
  };
  const view = document.defaultView;
  const events = ["resize", ...(options.events ?? [])];
  for (const type of events) {
    view?.addEventListener(type, fit);
  }
  const stopRefits = watchRefits(fit, element);
  const binding: ActionGroupFit = {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      if (state?.fit === binding) {
        delete state.fit;
      }
      for (const type of events) {
        view?.removeEventListener(type, fit);
      }
      stopRefits();
    },
    fit,
  };
  if (state !== undefined) {
    state.fit = binding;
  }
  return binding;
}

// One document's refits: each watched subtree and its fit, under one observer of the document.
interface Refit {
  readonly fit: () => unknown;
  readonly subtree: HTMLElement;
  readonly triggers: RefitTriggers;
}

// What refits a watched subtree: "all", font loads and changes in or over it, or "fonts", font
// loads alone, for a subtree whose own renders rewrite it.
export type RefitTriggers = "all" | "fonts";

export interface RefitOptions {
  // Default "all".
  readonly triggers?: RefitTriggers;
}

interface DocumentRefits {
  readonly entries: Set<Refit>;
  readonly observer: MutationObserver | undefined;
}

const documentRefits = new WeakMap<Document, DocumentRefits>();
// A loadingdone event runs every refit once, whichever subtree's listener takes it first.
const fontEvents = new WeakSet<Event>();

// Runs the due refits in one batch: outer subtrees before the subtrees inside them, in document
// order, then each outer one again, innermost first, after those inside it, so it measures what
// they arranged. A subtree not in its document is skipped. The changes the fits make are then
// dropped, so a refit never triggers another, and the first error a fit throws is rethrown after
// the others have run.
function runRefits(refits: DocumentRefits, due: ReadonlySet<Refit>): void {
  const order = [...due]
    .filter(({ subtree }) => subtree.isConnected)
    .sort((left, right) =>
      left.subtree === right.subtree
        ? 0
        : left.subtree.compareDocumentPosition(right.subtree) &
            left.subtree.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1,
    );
  const outer = order
    .filter(({ subtree }) =>
      order.some((other) => other.subtree !== subtree && subtree.contains(other.subtree)),
    )
    .reverse();
  let failure: { readonly error: unknown } | undefined;
  for (const refit of [...order, ...outer]) {
    if (!refits.entries.has(refit)) {
      continue;
    }
    try {
      refit.fit();
    } catch (error) {
      failure ??= { error };
    }
  }
  refits.observer?.takeRecords();
  if (failure !== undefined) {
    throw failure.error;
  }
}

// The refits a batch of changes makes due: each subtree holding a changed node, and each subtree
// inside a node that was shown, hidden or added.
function dueRefits(refits: DocumentRefits, records: readonly MutationRecord[]): Set<Refit> {
  const due = new Set<Refit>();
  for (const { addedNodes, target, type } of records) {
    const changed = type === "attributes" ? [target] : [...addedNodes];
    for (const refit of refits.entries) {
      if (
        refit.triggers === "all" &&
        !due.has(refit) &&
        (refit.subtree.contains(target) || changed.some((node) => node.contains(refit.subtree)))
      ) {
        due.add(refit);
      }
    }
  }
  return due;
}

function refitsOf(document: Document): DocumentRefits {
  let refits = documentRefits.get(document);
  if (refits === undefined) {
    const Observer = document.defaultView?.MutationObserver;
    const entries = new Set<Refit>();
    const observer =
      Observer === undefined
        ? undefined
        : new Observer((records) => {
            const due = dueRefits(created, records);
            if (due.size > 0) {
              runRefits(created, due);
            }
          });
    const created: DocumentRefits = { entries, observer };
    observer?.observe(document, {
      attributeFilter: ["hidden"],
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    documentRefits.set(document, created);
    refits = created;
  }
  return refits;
}

// Calls fit each time the document's fonts finish loading and after a change that can move
// subtree's layout: an element in it, or subtree or an ancestor, shown or hidden (the hidden
// attribute), a node added to or removed from it, its text changed, or subtree added to the
// document. Each batch of changes, delivered together, fits each watched subtree it touches once,
// outer subtrees first and again after those inside them; the changes the fits make are dropped.
// options.triggers "fonts" fits on font loads alone, and refitWithin still fits it. A subtree not
// in its document is not fitted. Until the returned removal.
export function watchRefits(fit: () => unknown, subtree: HTMLElement): () => void;
export function watchRefits(
  options: RefitOptions,
  fit: () => unknown,
  subtree: HTMLElement,
): () => void;
export function watchRefits(
  ...args:
    readonly [() => unknown, HTMLElement] | readonly [RefitOptions, () => unknown, HTMLElement]
): () => void {
  const [options, fit, subtree] = args.length === 2 ? [{}, ...args] : args;
  const document = subtree.ownerDocument;
  const refits = refitsOf(document);
  const refit: Refit = { fit, subtree, triggers: options.triggers ?? "all" };
  refits.entries.add(refit);
  const { fonts } = document as Partial<Pick<Document, "fonts">>;
  const onFonts = (event: Event) => {
    if (fontEvents.has(event)) {
      return;
    }
    fontEvents.add(event);
    // Every refit runs, so the changes not yet delivered need no batch of their own.
    refits.observer?.takeRecords();
    runRefits(refits, new Set(refits.entries));
  };
  fonts?.addEventListener("loadingdone", onFonts);
  let removed = false;
  return () => {
    if (removed) {
      return;
    }
    removed = true;
    fonts?.removeEventListener("loadingdone", onFonts);
    refits.entries.delete(refit);
    if (refits.entries.size === 0) {
      refits.observer?.disconnect();
      documentRefits.delete(document);
    }
  };
}

// Fits every subtree watched (watchRefits) in root, root's own included and whatever its triggers,
// now and in the same order as a batch of changes, such as after the game's view scale changes.
// Changes not yet delivered join the batch, and the changes the fits make are dropped.
export function refitWithin(root: Element): void {
  const refits = documentRefits.get(root.ownerDocument);
  if (refits === undefined) {
    return;
  }
  const due = dueRefits(refits, refits.observer?.takeRecords() ?? []);
  for (const refit of refits.entries) {
    if (root.contains(refit.subtree)) {
      due.add(refit);
    }
  }
  runRefits(refits, due);
}

// Shared press clamping for neighbouring members: action groups and elements whose box is their
// own press target, such as form rows. apply() measures where each shown member is under root, in
// whole base px at root's --ui-unit, and writes each group's press outsets clamped toward the
// other members' faces and boxes (separatePressAreas), so their press areas meet without overlap
// and no member needs a stacking order or an inset. It measures each member at its layout
// position: the box as drawn less the CSS translate of the member and of each ancestor below root,
// so a refusal shake or press shift that is playing moves no clamp. Apply after layout. A member
// group's arrange() and arrangeGrid() apply it again; apply after anything else moves a member.
// With projected groups the members share the projection's space instead: each group is as
// arranged, each element its placed form row box (createFormRows place), nothing is measured, and
// every group must be projected with the same projection.
export interface PressContext {
  // Adds a group, or an element that is its own press target. A view that wraps a group, such as
  // a modal frame's footer, is that group. Throws on a group already in another context or one
  // disposed.
  add(member: ActionGroupView | HTMLElement): void;
  // Removes a member; a group's outsets return to its own.
  remove(member: ActionGroupView | HTMLElement): void;
  apply(): void;
  // Removes every member.
  dispose(): void;
}

// The computed CSS translate of element in px, x then y. A percentage is of its layout box; a
// value other than a length or percentage counts as 0.
function translateOf(element: HTMLElement): readonly [number, number] {
  const value =
    element.ownerDocument.defaultView?.getComputedStyle(element).getPropertyValue("translate") ??
    "";
  const [x = "0", y = "0"] = value.trim() === "none" ? [] : value.trim().split(/\s+/);
  const length = (token: string, size: number) => {
    const number = Number.parseFloat(token);
    if (!Number.isFinite(number)) {
      return 0;
    }
    return token.endsWith("%") ? (number * size) / 100 : number;
  };
  return [length(x, element.offsetWidth), length(y, element.offsetHeight)];
}

export function createPressContext(root: HTMLElement): PressContext {
  // Each member's element: a group's, or the element that is its own press target.
  const members = new Map<HTMLElement, GroupState | undefined>();
  const elementOf = (member: ActionGroupView | HTMLElement) =>
    "arrange" in member ? member.element : member;
  const shown = (element: HTMLElement) =>
    element.isConnected && element.closest("[hidden]") === null;
  // Projected groups are already in the projection's one space, and a placed form row takes its
  // placed box, so nothing is measured.
  const applyProjected = () => {
    const placed = [...members].flatMap(([element, state]): PressMember<HTMLElement>[] => {
      if (!shown(element)) {
        return [];
      }
      if (state === undefined) {
        const box = placedBoxes.get(element);
        return box === undefined ? [] : [box];
      }
      if (state.arranged === undefined) {
        return [];
      }
      if (state.projected !== true) {
        throw new RangeError("A press context's groups are all projected or none");
      }
      return [state.arranged];
    });
    for (const member of separatePressAreas(placed)) {
      if ("actions" in member) {
        writeOutsets(member as Arranged);
      }
    }
  };
  const context: PressContext = {
    add(member) {
      const element = elementOf(member);
      const state = groupStates.get(element);
      if ("arrange" in member) {
        if (state === undefined || state.disposed === true) {
          throw new Error("Not a live action group");
        }
        if (state.context !== undefined && state.context !== context) {
          throw new RangeError("An action group belongs to one press context");
        }
        state.context = context;
      }
      members.set(element, "arrange" in member ? state : undefined);
    },
    apply() {
      const groups = [...members.values()].filter((state) => state?.arranged !== undefined);
      if (groups.some((state) => state!.projected === true)) {
        applyProjected();
        return;
      }
      const unit = readUnit(root);
      const axes = readFrameAxes(root.ownerDocument);
      const origin = frameBox(axes, root);
      // The layout box: as drawn in the page frame's axes, less each translate from element up to
      // root's children.
      const measure = (element: HTMLElement): Rect => {
        const rect = frameBox(axes, element);
        let left = rect.x - origin.x;
        let top = rect.y - origin.y;
        for (let node: HTMLElement | null = element; node !== null && node !== root;) {
          const [x, y] = translateOf(node);
          left -= x;
          top -= y;
          node = node.parentElement;
        }
        const x = Math.round(left / unit);
        const y = Math.round(top / unit);
        return {
          height: Math.round((top + rect.height) / unit) - y,
          width: Math.round((left + rect.width) / unit) - x,
          x,
          y,
        };
      };
      const placed = [...members].flatMap(([element, state]): PressMember<HTMLElement>[] => {
        if (!shown(element)) {
          return [];
        }
        if (state === undefined) {
          return [measure(element)];
        }
        if (state.arranged === undefined) {
          return [];
        }
        const { x, y } = measure(element);
        const move = (rect: Rect): Rect => ({ ...rect, x: rect.x + x, y: rect.y + y });
        const actions = state.arranged.actions.map((action) =>
          action.hidden
            ? action
            : { ...action, face: move(action.face), press: move(action.press) },
        );
        return [{ ...state.arranged, actions } as Arranged];
      });
      for (const member of separatePressAreas(placed)) {
        if ("actions" in member) {
          writeOutsets(member as Arranged);
        }
      }
    },
    dispose() {
      for (const element of [...members.keys()]) {
        context.remove(element);
      }
    },
    remove(member) {
      const element = elementOf(member);
      if (!members.has(element)) {
        return;
      }
      const state = members.get(element);
      members.delete(element);
      if (state !== undefined) {
        delete state.context;
        if (state.arranged !== undefined) {
          writeOutsets(state.arranged);
        }
      }
    },
  };
  return context;
}
