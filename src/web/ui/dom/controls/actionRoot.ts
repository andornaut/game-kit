import type { HoldRule, PressGuard } from "../../../../input/index.ts";
import {
  bindHoldActions,
  type HoldAction,
  type HoldActionBinding,
  type HoldActionsOptions,
} from "../../../input/dom/index.ts";
import { watchVisibilitySignals } from "../../../pwa/dom/visibility.ts";
import { guardClicks } from "../domPress.ts";
import type { ForegroundAction } from "../foregroundInput.ts";
import { type ButtonOptions, type ButtonView, createButton } from "./button.ts";
import { type CloseButtonOptions, createCloseButton } from "./closeButton.ts";
import { createFormRow, type FormRowOptions, type FormRowView } from "./formRow.ts";
import { createHudDisc, type HudDiscOptions, type HudDiscView } from "./hudDisc.ts";
import { createPager, type PagerOptions, type PagerView } from "./pager.ts";

// One action root per game UI root: the single binding through which every discrete control
// under it is pressed, tapped, held and confirmed from the keyboard. It installs the kit hold
// dispatcher (holdActions) and the click guard (domPress guardClicks) on root, keeps an action
// registry, and builds the kit's buttons, close buttons, form rows, HUD discs and pagers already
// bound to it.
// Ownership is by DOM ancestry at press time: the nearest live root above a bound element, or the
// root that shared a scope around it, dispatches, admits and guards it, whichever root made the
// binding and whether one did. A root's dispose() ends the bindings it made; root-free bindings
// (bindAction, bindActionView, bindHoldAction) last until their disposers. A root-free binding with
// no live root above it at a press holds on its own, through one hold dispatcher per document,
// under its RootFreeHold rule. A nested root owns its subtree. Every root above an element must
// still admit it. A native click that an element's own listener answers (bindView,
// bindActionView, bindHoldAction, click: "element") passes the owning root's admission in document
// capture first, as a root-built control's click does.

// The discrete controls assertBound requires to be bound, unless the context names its own.
export const DISCRETE_CONTROLS = [
  "button",
  'input:is([type="button" i], [type="submit" i], [type="reset" i], [type="checkbox" i], [type="radio" i])',
  '[role="button"], [role="checkbox"], [role="radio"], [role="switch"]',
  "[data-action]",
].join(", ");

// The Kit's hold rule for a root-free binding with no live root above it: a press held 500 ms
// within 10 CSS px holds.
export const DEFAULT_HOLD_MS = 500;
export const DEFAULT_SLOP_PX = 10;

// A root-free binding's own hold rule, used only while no live root is above it.
export interface RootFreeHold {
  // In milliseconds. Defaults to DEFAULT_HOLD_MS.
  readonly holdMs?: number;
  // The slop in client CSS px at element, read at each press. Defaults to DEFAULT_SLOP_PX.
  readonly slopPx?: (element: HTMLElement) => number;
}

export interface ActionRootPointerRelease {
  // Observe presses on this target instead of root, such as the document for a canvas region.
  readonly pointerTarget?: HTMLElement | Document;
  // The bound element a press is on, null to refuse it, or undefined to hit-test its point.
  readonly resolvePointer?: (event: PointerEvent) => HTMLElement | null | undefined;
  // The pressed element while a press is owned, then null.
  readonly onPressChange?: (element: HTMLElement | null) => void;
}

export interface ActionRootContext {
  // The game's hold duration for every discrete control, in milliseconds.
  readonly holdMs: number;
  // The hold slop in client CSS px at element, read at each press.
  readonly slopPx: (element: HTMLElement) => number;
  // Whether element may act now: readiness, the current view and other caller admission.
  readonly current: (element: HTMLElement) => boolean;
  // Captured at pointerdown and held to release: clicks, foreground surfaces and holds.
  readonly guard: PressGuard;
  // Holds only, where the root admits a contact separately. Defaults to guard.
  readonly holdGuard?: PressGuard;
  readonly allowNonPrimaryTouch?: boolean;
  // The root owns short releases as well as holds; native clicks then answer keys only.
  readonly pointerRelease?: ActionRootPointerRelease;
  // Reports scope and readiness changes; the root cancels its pending press on each.
  readonly subscribe?: (invalidate: () => void) => () => void;
  // Runs as a hold fires, before its action, such as to cancel a scene's own press.
  readonly beforeHold?: (element: HTMLElement) => void;
  // The selector assertBound audits. Defaults to DISCRETE_CONTROLS.
  readonly discrete?: string;
}

// A caller action on an element that is not a kit control.
export interface RootAction {
  readonly activate: () => void;
  readonly available: () => boolean;
  // A different hold action. Omitted, a hold activates.
  readonly hold?: () => void;
  // Compared with Object.is. Defaults to the binding, so a rebound element is a new action.
  readonly identity?: unknown;
  readonly ownAriaDisabled?: HoldAction["ownAriaDisabled"];
  readonly beginPressFeedback?: HoldAction["beginPressFeedback"];
  // Who answers native clicks: a root listener (the default) or one the element already has,
  // which runs only for a click the root admits.
  readonly click?: "root" | "element";
  // "caller": the caller's own gesture takes pointer taps and holds; keys still come here.
  readonly pointer?: "root" | "caller";
  // "self": presses on descendants are not this action's.
  readonly hitTarget?: "descendants" | "self";
  // Runs before a root-answered click activates; false refuses the click. A click from inside a
  // nested bound control never reaches it: that control answers its own clicks.
  readonly admitClick?: (event: MouseEvent) => boolean;
  // Pointer-release roots: maps a physical point in this element to a bound descendant, null
  // to refuse, or undefined to keep the physical target.
  readonly resolvePointer?: (
    context: { readonly physicalTarget: Element },
    event: PointerEvent,
  ) => HTMLElement | null | undefined;
}

// A kit control view the root resolves through its own descriptors.
export type ActionView = Pick<ButtonView, "element" | "foregroundAction" | "holdAction">;

// What the pre-bound factories take in place of a rule: press paint and pointer ownership.
export interface RootControlOptions {
  // "manual": the caller paints presses through setPressed. Defaults to "owned".
  readonly pressFeedback?: "manual" | "owned";
  // "caller": the caller's own gesture takes pointer taps and holds, as RootAction.pointer.
  readonly pointer?: "root" | "caller";
}

// What bindView and bindActionView take with a view: who owns its pointer presses.
export type RootViewOptions = Pick<RootControlOptions, "pointer">;

// What bindActionView takes with a view: RootViewOptions and the root-free hold rule.
export type RootFreeViewOptions = RootViewOptions & RootFreeHold;

type ViewArguments = readonly [ActionView] | readonly [RootFreeViewOptions, ActionView];

export type RootButtonOptions = Omit<ButtonOptions, "pressFeedback" | "rule"> & RootControlOptions;
export type RootCloseButtonOptions = Omit<CloseButtonOptions, "pressFeedback" | "rule"> &
  RootControlOptions;
export type RootFormRowOptions = Omit<FormRowOptions, "pressFeedback" | "rule"> &
  RootControlOptions;
export type RootHudDiscOptions = Omit<HudDiscOptions, "pressFeedback" | "rule"> &
  RootControlOptions;
export type RootPagerOptions = Omit<PagerOptions, "pressFeedback" | "rule"> &
  Pick<RootControlOptions, "pressFeedback">;

export interface ActionRoot {
  readonly element: HTMLElement;
  // The root's guard, for the foreground surface that resolves through resolveForeground.
  readonly guard: PressGuard;
  // Registers action on element and answers its native clicks. One binding per element.
  bind(action: RootAction, element: HTMLElement): () => void;
  // Registers a kit view created elsewhere. Its own native click handler stays and runs only for
  // a click the root admits, so the view acts as one the root built. options.pointer "caller"
  // leaves its pointer taps and holds to the caller's own gesture; its keys stay the view's.
  bindView(view: ActionView): () => void;
  bindView(options: RootViewOptions, view: ActionView): () => void;
  // The loading-failure and crash-screen port: binds their original element and action.
  readonly bindHoldAction: HoldActionBinding;
  button(options: RootButtonOptions): ButtonView;
  closeButton(options: RootCloseButtonOptions): ButtonView;
  formRow(options: RootFormRowOptions): FormRowView;
  hudDisc(options: RootHudDiscOptions): HudDiscView;
  pager(options: RootPagerOptions): PagerView;
  // The hold descriptor for a press at target, for this root's dispatcher and its tests.
  resolveHold(target: EventTarget | null): HoldAction | null;
  // The foreground action at target: a ForegroundSurface's resolve.
  resolveForeground(target: EventTarget): ForegroundAction | null;
  // Throws unless every discrete control in subtree has an action binding, made by any root or
  // root-free: whichever live root is above it at a press owns it.
  assertBound(subtree?: HTMLElement): void;
  // Lets scope, inside a nested root, belong to this root instead.
  share(scope: HTMLElement): () => void;
  // Ends the pending press after a scope or readiness change the root was not told about.
  cancel(): void;
  dispose(): void;
}

interface RootRecord {
  active: boolean;
  readonly api: ActionRoot;
  // The bindings this root made, which its dispose() ends.
  readonly bound: Set<Entry>;
  readonly context: ActionRootContext;
  readonly element: HTMLElement;
}

interface Entry {
  readonly action?: RootAction;
  readonly element: HTMLElement;
  // The element's own listener answers native clicks, behind the owning root's admission.
  readonly ownClick: boolean;
  readonly pointer: "root" | "caller";
  // The root that made the binding, or undefined for a root-free one. It owns the binding's
  // lifetime only: the press-time owner is found by ancestry.
  readonly record: RootRecord | undefined;
  // A root-free binding's hold rule, for its holds with no live root above it.
  readonly rule?: (element: HTMLElement) => HoldRule;
  readonly view?: ActionView;
}

const records = new WeakMap<HTMLElement, RootRecord>();
const shares = new WeakMap<HTMLElement, RootRecord>();
const entries = new WeakMap<HTMLElement, Entry>();
const releases = new WeakMap<Entry, () => void>();

// The live root that owns element: the nearest shared scope or root above it.
function owner(element: HTMLElement): RootRecord | undefined {
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    const record = shares.get(node) ?? records.get(node);
    if (record !== undefined) {
      return record.active ? record : undefined;
    }
  }
  return undefined;
}

// Every root above element admits it.
function allows(element: HTMLElement): boolean {
  for (let node: HTMLElement | null = element; node !== null; node = node.parentElement) {
    const record = records.get(node);
    if (
      record !== undefined &&
      (!record.active || !record.context.guard.gate.accepts() || !record.context.current(element))
    ) {
      return false;
    }
  }
  return true;
}

function shown(element: HTMLElement): boolean {
  return element.isConnected && element.closest("[hidden], [inert]") === null;
}

// Whether element, bound by made (undefined for a root-free binding), may act now. Its owner at
// this moment admits it. With no live root above it, a root's binding never acts and a root-free
// one acts on its own while shown, as a control in a document without action roots.
function acts(made: RootRecord | undefined, element: HTMLElement): boolean {
  const record = owner(element);
  if (record === undefined) {
    return made === undefined && shown(element);
  }
  return record.active && shown(element) && allows(element);
}

function live(entry: Entry): boolean {
  return entries.get(entry.element) === entry && acts(entry.record, entry.element);
}

// Whether record answers for entry's native clicks now: it owns the element, or made the binding
// and no live root is above the element.
function answers(record: RootRecord, entry: Entry): boolean {
  const at = owner(entry.element);
  return at === record || (at === undefined && entry.record === record);
}

// The root that owns element, if it is live.
export function actionRootOf(element: HTMLElement): ActionRoot | undefined {
  return owner(element)?.api;
}

function describe(control: HTMLElement): string {
  return control.outerHTML.slice(0, 120);
}

// Refuses a disposed root, which a factory checks before it builds a view that nothing would
// dispose.
function checkActive(record: Entry["record"]): void {
  if (record?.active === false) {
    throw new Error("The action root has been disposed");
  }
}

function add(entry: Entry, release: () => void = () => undefined): Entry {
  checkActive(entry.record);
  if (entries.has(entry.element)) {
    throw new Error("A control must have one action binding");
  }
  const free = entry.rule === undefined ? undefined : holdFree(entry.element.ownerDocument);
  entries.set(entry.element, entry);
  releases.set(entry, () => {
    try {
      release();
    } finally {
      free?.();
    }
  });
  entry.record?.bound.add(entry);
  return entry;
}

function remove(entry: Entry): void {
  const release = releases.get(entry);
  if (release === undefined) {
    return;
  }
  releases.delete(entry);
  entry.record?.bound.delete(entry);
  if (entries.get(entry.element) === entry) {
    entries.delete(entry.element);
  }
  release();
}

// The nearest bound element at target and its entry, inside boundary when one is given. A root
// inside boundary, or any root without one, owns the subtree under it: undefined there.
function nearest(
  context: {
    readonly boundary: HTMLElement | undefined;
    readonly view: Window & typeof globalThis;
  },
  target: EventTarget | null,
): Entry | undefined {
  const { boundary, view } = context;
  if (!(target instanceof view.Node)) {
    return undefined;
  }
  const within = (node: HTMLElement) => boundary === undefined || boundary.contains(node);
  for (
    let node: HTMLElement | null =
      target instanceof view.HTMLElement ? target : target.parentElement;
    node !== null && within(node);
    node = node.parentElement
  ) {
    const entry = entries.get(node);
    if (entry !== undefined) {
      return entry.action?.hitTarget !== "self" || node === target ? entry : undefined;
    }
    if (node !== boundary && records.has(node)) {
      return undefined;
    }
  }
  return undefined;
}

// The hold descriptor for a press on entry under rule, if it may act now. beforeHold runs as a
// hold fires, before its action.
function holdOf(
  context: {
    readonly beforeHold: ((element: HTMLElement) => void) | undefined;
    readonly rule: (element: HTMLElement) => HoldRule;
  },
  entry: Entry,
): HoldAction | null {
  if (entry.pointer === "caller" || !live(entry)) {
    return null;
  }
  const { action, element } = entry;
  const held = (run: () => void) => () => {
    context.beforeHold?.(element);
    if (live(entry)) {
      run();
    }
  };
  if (action === undefined) {
    const descriptor = entry.view!.holdAction();
    if (descriptor === null) {
      return null;
    }
    return {
      ...descriptor,
      activate: () => {
        if (live(entry)) {
          descriptor.activate();
        }
      },
      available: () => live(entry) && descriptor.available(),
      hold: held(descriptor.hold ?? descriptor.activate),
      rule: context.rule(element),
    };
  }
  const begin = action.beginPressFeedback;
  return {
    activate: () => {
      if (live(entry) && action.available()) {
        action.activate();
      }
    },
    available: () => live(entry) && action.available(),
    ...(begin === undefined
      ? {}
      : { beginPressFeedback: () => (live(entry) ? begin() : undefined) }),
    element,
    hold: held(() => {
      if (action.available()) {
        (action.hold ?? action.activate)();
      }
    }),
    identity: action.identity ?? entry,
    ...(action.ownAriaDisabled === undefined ? {} : { ownAriaDisabled: action.ownAriaDisabled }),
    rule: context.rule(element),
  };
}

// Root-free holds: one dispatcher per document, at its document element, while any root-free
// binding there lasts. It takes a press only on a root-free binding with no live root above it, so
// a root's own dispatcher and this one never both hold one press. Its gate admits every press:
// the binding's availability and visibility decide.
const FREE_GUARD: PressGuard = { gate: { accepts: () => true, capture: () => () => true } };
const freeHolds = new WeakMap<Document, { count: number; readonly stop: () => void }>();

// Keeps document's root-free dispatcher while the returned release is not called.
function holdFree(document: Document): (() => void) | undefined {
  const view = document.defaultView;
  if (view === null) {
    return undefined;
  }
  let free = freeHolds.get(document);
  if (free === undefined) {
    const stop = bindHoldActions(
      {
        guard: FREE_GUARD,
        resolve: (target) => {
          const entry = nearest({ boundary: undefined, view }, target);
          const rule = entry?.rule;
          return entry === undefined || rule === undefined || owner(entry.element) !== undefined
            ? null
            : holdOf({ beforeHold: undefined, rule }, entry);
        },
      },
      document.documentElement,
    );
    free = { count: 0, stop };
    freeHolds.set(document, free);
  }
  const held = free;
  held.count += 1;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    held.count -= 1;
    if (held.count === 0 && freeHolds.get(document) === held) {
      freeHolds.delete(document);
      held.stop();
    }
  };
}

function checkHoldMs(holdMs: number): void {
  if (!Number.isFinite(holdMs) || holdMs < 0) {
    throw new RangeError("Hold duration must be finite and nonnegative");
  }
}

// A root-free binding's hold rule: options over the Kit's.
function freeRule(options: RootFreeHold): (element: HTMLElement) => HoldRule {
  const { holdMs = DEFAULT_HOLD_MS, slopPx = () => DEFAULT_SLOP_PX } = options;
  checkHoldMs(holdMs);
  return (element) => ({ holdMs, slopPx: slopPx(element) });
}

// Whether a bound element, in any root or none, lies between target and element: the nearest
// bound control answers a click, so an ancestor binding leaves a nested control's click to it.
function nested(target: EventTarget | null, element: HTMLElement): boolean {
  const view = element.ownerDocument.defaultView;
  if (view === null) {
    return false;
  }
  for (
    let node = target instanceof view.Element ? target : null;
    node !== null && node !== element;
    node = node.parentElement
  ) {
    if (node instanceof view.HTMLElement && entries.has(node)) {
      return true;
    }
  }
  return false;
}

// The maker of a binding: the root that made it, or none and its root-free hold rule.
type Maker =
  | { readonly made: RootRecord; readonly rule?: never }
  | { readonly made?: never; readonly rule: (element: HTMLElement) => HoldRule };

// Binds action on element for its maker.
function bindEntry(maker: Maker, action: RootAction, element: HTMLElement) {
  const listens = action.click !== "element";
  const entry: Entry = {
    action,
    element,
    ownClick: !listens,
    pointer: action.pointer ?? "root",
    record: maker.made,
    ...(maker.rule === undefined ? {} : { rule: maker.rule }),
  };
  const onClick = (event: MouseEvent) => {
    if (
      (action.hitTarget === "self" && event.target !== element) ||
      nested(event.target, element) ||
      (event.detail !== 0 &&
        (owner(element)?.context.pointerRelease !== undefined || entry.pointer === "caller")) ||
      !live(entry) ||
      !action.available() ||
      action.admitClick?.(event) === false
    ) {
      return;
    }
    action.activate();
  };
  add(entry, () => {
    if (listens) {
      element.removeEventListener("click", onClick);
    }
  });
  if (listens) {
    element.addEventListener("click", onClick);
  }
  return () => remove(entry);
}

function bindEntryView(made: RootRecord | undefined, args: ViewArguments): () => void {
  const [options, view]: readonly [RootFreeViewOptions, ActionView] =
    args.length === 1 ? [{}, args[0]] : args;
  const entry = add({
    element: view.element,
    ownClick: true,
    pointer: options.pointer ?? "root",
    record: made,
    ...(made === undefined ? { rule: freeRule(options) } : {}),
    view,
  });
  return () => remove(entry);
}

// Binds action on element with no root: at each press the nearest live action root above element
// owns it, as if that root had bound it. With none, element acts on its own: native clicks and
// keys as before, and holds under options (RootFreeHold, the Kit's 500 ms and 10 px by default).
// An element takes one binding, root-free or not.
export function bindAction(action: RootAction, element: HTMLElement): () => void;
export function bindAction(
  options: RootFreeHold,
  action: RootAction,
  element: HTMLElement,
): () => void;
export function bindAction(
  ...args: readonly [RootAction, HTMLElement] | readonly [RootFreeHold, RootAction, HTMLElement]
): () => void {
  const [options, action, element] = args.length === 2 ? [{}, ...args] : args;
  return bindEntry({ rule: freeRule(options) }, action, element);
}

// Registers a kit view with no root, keeping its native click handler: the nearest live action
// root above it at each press dispatches its holds and keys and admits its clicks, and with none
// it holds under options as bindAction does. options.pointer "caller" leaves its pointer taps and
// holds to the caller's own gesture, as bindView's does.
export function bindActionView(view: ActionView): () => void;
export function bindActionView(options: RootFreeViewOptions, view: ActionView): () => void;
export function bindActionView(...args: ViewArguments): () => void {
  return bindEntryView(undefined, args);
}

// A HoldActionBinding's action as a RootAction its element's own listener answers, with its press
// paint.
function holdRootAction(action: Parameters<HoldActionBinding>[0]): RootAction {
  const { activate, available, beginPressFeedback } = action;
  return {
    activate,
    available,
    ...(beginPressFeedback === undefined ? {} : { beginPressFeedback }),
    click: "element",
  };
}

// The root-free HoldActionBinding, for a control a Kit factory builds outside or before its root:
// GraphicsStatusOptions, LoadingFailureContext and CrashScreenOptions, which the latter two use by
// default. options sets its hold rule with no root above it, as bindAction's does.
export function bindHoldAction(action: Parameters<HoldActionBinding>[0]): () => void;
export function bindHoldAction(
  options: RootFreeHold,
  action: Parameters<HoldActionBinding>[0],
): () => void;
export function bindHoldAction(
  ...args:
    | readonly [Parameters<HoldActionBinding>[0]]
    | readonly [RootFreeHold, Parameters<HoldActionBinding>[0]]
): () => void {
  const [options, action] = args.length === 1 ? [{}, ...args] : args;
  return bindAction(options, holdRootAction(action), action.element);
}

export function createActionRoot(context: ActionRootContext, root: HTMLElement): ActionRoot {
  const { holdMs } = context;
  checkHoldMs(holdMs);
  const document = root.ownerDocument;
  const view = document.defaultView;
  if (view === null) {
    throw new Error("An action root requires a document window");
  }
  if (records.get(root)?.active === true || shares.has(root)) {
    throw new Error("An element can hold one action root");
  }
  const scopes = new Set<HTMLElement>();
  const { pointerRelease } = context;

  // The nearest bound element at target inside this root, stopping at a nested root, if this root
  // owns it now.
  const find = (target: EventTarget | null): Entry | undefined => {
    const entry = nearest({ boundary: root, view }, target);
    return entry !== undefined && owner(entry.element) === record ? entry : undefined;
  };

  const rule = (element: HTMLElement) => ({ holdMs, slopPx: context.slopPx(element) });

  const resolveHold = (target: EventTarget | null): HoldAction | null => {
    const entry = find(target);
    return entry === undefined ? null : holdOf({ beforeHold: context.beforeHold, rule }, entry);
  };

  const resolveForeground = (target: EventTarget): ForegroundAction | null => {
    const entry = find(target);
    if (entry === undefined || !live(entry)) {
      return null;
    }
    const { action, element } = entry;
    if (action === undefined) {
      const descriptor = entry.view!.foregroundAction();
      return descriptor === null
        ? null
        : {
            ...descriptor,
            activate: () => {
              if (live(entry)) {
                descriptor.activate();
              }
            },
            available: () => live(entry) && descriptor.available(),
          };
    }
    const begin = action.beginPressFeedback;
    return {
      activate: () => {
        if (live(entry) && action.available()) {
          action.activate();
        }
      },
      available: () => live(entry) && action.available(),
      ...(begin === undefined
        ? {}
        : { beginPressFeedback: () => (live(entry) ? begin() : undefined) }),
      element,
      identity: action.identity ?? entry,
      // A native button's Enter and Space become the click its listener answers.
      ...(element instanceof view.HTMLButtonElement ? { native: true as const } : {}),
    };
  };

  // A pointer-release press at its physical point, mapped through the nearest surface on it.
  const resolvePointer = (event: PointerEvent): HoldAction | null => {
    const chosen = pointerRelease?.resolvePointer?.(event);
    if (chosen !== undefined) {
      return chosen === null ? null : resolveHold(chosen);
    }
    const physical = document.elementFromPoint(event.clientX, event.clientY);
    if (physical === null || !root.contains(physical)) {
      return null;
    }
    for (
      let node: HTMLElement | null =
        physical instanceof view.HTMLElement ? physical : physical.parentElement;
      node !== null && root.contains(node);
      node = node.parentElement
    ) {
      const entry = entries.get(node);
      const map = entry?.action?.resolvePointer;
      if (entry !== undefined && map !== undefined) {
        if (owner(node) !== record || !live(entry)) {
          return null;
        }
        const mapped = map({ physicalTarget: physical }, event);
        if (mapped === undefined) {
          break;
        }
        if (mapped === null || !live(entry) || !node.contains(mapped)) {
          return null;
        }
        return resolveHold(mapped);
      }
      if (node !== root && records.has(node)) {
        break;
      }
    }
    return resolveHold(physical);
  };

  const bind = (action: RootAction, element: HTMLElement) =>
    bindEntry({ made: record }, action, element);

  // A kit control built on this root: its rule reads the slop at its element, and its action
  // is the caller's only while its owning root admits the control.
  const control = <View extends ActionView & { dispose(): void }>(
    options: {
      readonly getAction: ButtonOptions["getAction"];
      readonly pointer: RootControlOptions["pointer"];
      readonly pressFeedback: RootControlOptions["pressFeedback"];
    },
    create: (shared: Pick<ButtonOptions, "getAction" | "pressFeedback" | "rule">) => View,
  ): View => {
    checkActive(record);
    // Filled once the view exists: construction reads neither.
    const mounted: { element?: HTMLElement; entry?: Entry } = {};
    const created = create({
      getAction: (button) =>
        mounted.entry !== undefined && live(mounted.entry) ? options.getAction(button) : null,
      ...(options.pressFeedback === "manual" ? {} : { pressFeedback: "owned" as const }),
      rule: {
        holdMs,
        get slopPx() {
          return mounted.element === undefined ? 0 : context.slopPx(mounted.element);
        },
      },
    });
    const owned = add({
      element: created.element,
      ownClick: false,
      pointer: options.pointer ?? "root",
      record,
      view: created,
    });
    mounted.element = created.element;
    mounted.entry = owned;
    return {
      ...created,
      dispose() {
        remove(owned);
        created.dispose();
      },
    };
  };

  const stopHolds = (() => {
    const shared: HoldActionsOptions = {
      ...(context.allowNonPrimaryTouch === undefined
        ? {}
        : { allowNonPrimaryTouch: context.allowNonPrimaryTouch }),
      guard: context.holdGuard ?? context.guard,
      resolve: resolveHold,
    };
    if (pointerRelease === undefined) {
      return bindHoldActions(shared, root);
    }
    const { onPressChange, pointerTarget } = pointerRelease;
    return bindHoldActions(
      {
        ...shared,
        activation: "pointer-release",
        ...(onPressChange === undefined
          ? {}
          : { onPressChange: (action) => onPressChange(action?.element ?? null) }),
        ...(pointerTarget === undefined ? {} : { pointerTarget }),
        resolvePointer,
      },
      root,
    );
  })();
  const stopClicks = guardClicks(context.guard, root);
  // Refuses, before any element listener, a native click on an element-answered binding this root
  // owns that it does not admit now, root-free or made by any root, and a pointer click on a kit
  // view whose pointer presses are the caller's, which its gesture already took. Document capture
  // also covers an element this root bound that is now outside every root, which a root-built
  // control refuses through its action.
  const admitOwnClick = (event: MouseEvent) => {
    const { target } = event;
    for (
      let node = target instanceof view.Element ? target : null;
      node !== null;
      node = node.parentElement
    ) {
      const entry = node instanceof view.HTMLElement ? entries.get(node) : undefined;
      if (entry !== undefined) {
        if (
          answers(record, entry) &&
          (entry.action?.hitTarget !== "self" || node === target) &&
          ((entry.ownClick && !live(entry)) ||
            (entry.view !== undefined && entry.pointer === "caller" && event.detail !== 0))
        ) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
        return;
      }
    }
  };
  document.addEventListener("click", admitOwnClick, true);
  const cancel = () => {
    if (record.active) {
      stopHolds.cancel();
    }
  };
  const stopVisibility = watchVisibilitySignals(
    { pageHideTarget: view, visibilityTarget: document },
    (event) => {
      if (event.type === "pagehide" || document.hidden) {
        cancel();
      }
    },
  );
  let stopSubscription: (() => void) | undefined;

  const api: ActionRoot = {
    assertBound(subtree = root) {
      if (!record.active) {
        throw new Error("The action root has been disposed");
      }
      const selector = context.discrete ?? DISCRETE_CONTROLS;
      const controls = [...subtree.querySelectorAll<HTMLElement>(selector)];
      if (subtree.matches(selector)) {
        controls.unshift(subtree);
      }
      for (const discrete of controls) {
        const label = discrete.matches('input:is([type="checkbox" i], [type="radio" i])')
          ? discrete.closest("label")
          : null;
        const entry = entries.get(discrete) ?? (label === null ? undefined : entries.get(label));
        if (entry === undefined) {
          throw new Error(`Discrete control has no action binding: ${describe(discrete)}`);
        }
      }
    },
    bind,
    bindHoldAction: (action) => bind(holdRootAction(action), action.element),
    bindView: (...args: ViewArguments) => bindEntryView(record, args),
    button: (options) => {
      const { getAction, pointer, pressFeedback, ...rest } = options;
      return control({ getAction, pointer, pressFeedback }, (shared) =>
        createButton(document, { ...rest, ...shared }),
      );
    },
    cancel,
    closeButton: (options) => {
      const { getAction, pointer, pressFeedback, ...rest } = options;
      return control({ getAction, pointer, pressFeedback }, (shared) =>
        createCloseButton(document, { ...rest, ...shared }),
      );
    },
    dispose() {
      if (!record.active) {
        return;
      }
      try {
        for (const entry of [...record.bound]) {
          remove(entry);
        }
        for (const scope of scopes) {
          if (shares.get(scope) === record) {
            shares.delete(scope);
          }
        }
        scopes.clear();
      } finally {
        record.active = false;
        if (records.get(root) === record) {
          records.delete(root);
        }
        stopSubscription?.();
        stopVisibility();
        document.removeEventListener("click", admitOwnClick, true);
        stopClicks();
        stopHolds();
      }
    },
    element: root,
    formRow: (options) => {
      const { getAction, pointer, pressFeedback, ...rest } = options;
      return control({ getAction, pointer, pressFeedback }, (shared) =>
        createFormRow(document, { ...rest, ...shared }),
      );
    },
    guard: context.guard,
    hudDisc: (options) => {
      const { getAction, pointer, pressFeedback, ...rest } = options;
      return control({ getAction, pointer, pressFeedback }, (shared) =>
        createHudDisc(document, { ...rest, ...shared }),
      );
    },
    pager: (options) => {
      const { active, pressFeedback, ...rest } = options;
      checkActive(record);
      // Filled once the pager exists: construction reads neither.
      const mounted: { group?: HTMLElement; steps: readonly Entry[] } = { steps: [] };
      const pager = createPager(document, {
        ...rest,
        active: () =>
          mounted.steps.length > 0 &&
          mounted.steps.every((step) => entries.get(step.element) === step) &&
          mounted.group !== undefined &&
          acts(record, mounted.group) &&
          active?.() !== false,
        ...(pressFeedback === "manual" ? {} : { pressFeedback: "owned" as const }),
        rule: {
          holdMs,
          get slopPx() {
            return mounted.group === undefined ? 0 : context.slopPx(mounted.group);
          },
        },
      });
      const owned = [pager.previous, pager.next].map((step) =>
        add({ element: step.element, ownClick: false, pointer: "root", record, view: step }),
      );
      mounted.group = pager.element;
      mounted.steps = owned;
      return {
        ...pager,
        dispose() {
          for (const step of owned) {
            remove(step);
          }
          pager.dispose();
        },
      };
    },
    resolveForeground,
    resolveHold,
    share(scope) {
      if (
        !record.active ||
        scope === root ||
        !root.contains(scope) ||
        shares.has(scope) ||
        records.has(scope)
      ) {
        throw new Error("A shared scope must be a free element inside a live action root");
      }
      shares.set(scope, record);
      scopes.add(scope);
      return () => {
        if (shares.get(scope) === record) {
          shares.delete(scope);
        }
        scopes.delete(scope);
      };
    },
  };
  const record: RootRecord = { active: true, api, bound: new Set(), context, element: root };
  records.set(root, record);
  try {
    stopSubscription = context.subscribe?.(cancel);
  } catch (error) {
    api.dispose();
    throw error;
  }
  return api;
}
