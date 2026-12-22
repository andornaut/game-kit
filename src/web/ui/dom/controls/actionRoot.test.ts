// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate, type ModalInputGate } from "../../../../input/modalInput.ts";
import {
  type ActionRoot,
  type ActionRootContext,
  actionRootOf,
  bindAction,
  bindActionView,
  bindHoldAction,
  createActionRoot,
  DEFAULT_HOLD_MS,
  DEFAULT_SLOP_PX,
} from "./actionRoot.ts";
import { createButton } from "./button.ts";

function pointer(type: string, target: EventTarget, init: PointerEventInit = {}) {
  const event = new PointerEvent(type, {
    bubbles: true,
    button: 0,
    cancelable: true,
    clientX: 8,
    clientY: 8,
    isPrimary: true,
    pointerId: 4,
    pointerType: "mouse",
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

function click(target: EventTarget, detail = 1) {
  const event =
    detail === 0
      ? new MouseEvent("click", { bubbles: true, cancelable: true, detail })
      : new PointerEvent("click", { bubbles: true, cancelable: true, detail, pointerId: 4 });
  target.dispatchEvent(event);
  return event;
}

// A short tap: down, up and the browser's click.
function tap(target: EventTarget) {
  pointer("pointerdown", target);
  pointer("pointerup", target);
  return click(target);
}

// A hold past holdMs, then its release and the browser's click.
function hold(target: EventTarget) {
  pointer("pointerdown", target);
  vi.advanceTimersByTime(500);
  pointer("pointerup", target);
  return click(target);
}

let host: HTMLElement;
let gate: ModalInputGate;
let current: boolean;
const roots: ActionRoot[] = [];

function context(overrides: Partial<ActionRootContext> = {}): ActionRootContext {
  return {
    current: () => current,
    guard: { gate },
    holdMs: 500,
    slopPx: () => 5,
    ...overrides,
  };
}

function actionRoot(element = host, overrides: Partial<ActionRootContext> = {}) {
  const root = createActionRoot(context(overrides), element);
  roots.push(root);
  return root;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  host = document.createElement("div");
  document.body.append(host);
  gate = createModalInputGate();
  current = true;
});

afterEach(() => {
  for (const root of roots.splice(0)) {
    root.dispose();
  }
  document.body.replaceChildren();
  vi.useRealTimers();
});

describe("createActionRoot", () => {
  it("taps and holds a pre-bound kit button once each and suppresses the held release", () => {
    const root = actionRoot();
    const activate = vi.fn();
    const button = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
    });
    host.append(button.element);
    expect(button.element.getAttribute("data-ui-press-feedback")).toBe("owned");
    tap(button.element);
    expect(activate).toHaveBeenCalledOnce();
    expect(hold(button.element).defaultPrevented).toBe(true);
    expect(activate).toHaveBeenCalledTimes(2);
    click(button.element, 0);
    expect(activate).toHaveBeenCalledTimes(3);
  });

  it("binds a caller action with its hold override and answers keyboard clicks", () => {
    const root = actionRoot();
    const element = document.createElement("div");
    element.setAttribute("role", "button");
    host.append(element);
    const activate = vi.fn();
    const held = vi.fn();
    root.bind({ activate, available: () => true, hold: held }, element);
    tap(element);
    expect(activate).toHaveBeenCalledOnce();
    hold(element);
    expect(held).toHaveBeenCalledOnce();
    expect(activate).toHaveBeenCalledOnce();
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(() => root.bind({ activate, available: () => true }, element)).toThrow(
      "one action binding",
    );
  });

  it("leaves a click inside a nested bound control to that control alone", () => {
    const root = actionRoot();
    const panel = document.createElement("div");
    const words = document.createElement("p");
    const previousAction = vi.fn();
    const previous = root.button({
      content: { kind: "text", label: "Previous" },
      getAction: () => ({ activate: previousAction }),
    });
    const chip = document.createElement("span");
    chip.setAttribute("role", "button");
    const nestedHost = document.createElement("div");
    const nestedChip = document.createElement("span");
    nestedHost.append(nestedChip);
    panel.append(words, previous.element, chip, nestedHost);
    host.append(panel);
    const advance = vi.fn();
    const select = vi.fn();
    const pick = vi.fn();
    const admitClick = vi.fn(() => true);
    root.bind({ activate: advance, admitClick, available: () => true }, panel);
    root.bind({ activate: select, available: () => true }, chip);
    actionRoot(nestedHost).bind({ activate: pick, available: () => true }, nestedChip);
    // Keyboard, scripted and pointer clicks on each nested control reach only that control.
    click(previous.element, 0);
    previous.element.click();
    tap(previous.element);
    expect(previousAction).toHaveBeenCalledTimes(3);
    click(chip, 0);
    expect(select).toHaveBeenCalledOnce();
    click(nestedChip, 0);
    expect(pick).toHaveBeenCalledOnce();
    expect(advance).not.toHaveBeenCalled();
    expect(admitClick).not.toHaveBeenCalled();
    // A click on the panel's own content is the panel's, behind its admitClick.
    click(words, 0);
    expect(advance).toHaveBeenCalledOnce();
    admitClick.mockReturnValue(false);
    click(words, 0);
    expect(admitClick).toHaveBeenCalledTimes(2);
    expect(advance).toHaveBeenCalledOnce();
  });

  it("refuses clicks, holds and foreground actions while current is false", () => {
    const root = actionRoot();
    const activate = vi.fn();
    const button = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
    });
    host.append(button.element);
    current = false;
    tap(button.element);
    hold(button.element);
    click(button.element, 0);
    expect(activate).not.toHaveBeenCalled();
    expect(root.resolveHold(button.element)).toBeNull();
    expect(root.resolveForeground(button.element)).toBeNull();
    current = true;
    const action = root.resolveForeground(button.element)!;
    expect(action.native).toBe(true);
    current = false;
    expect(action.available()).toBe(false);
  });

  it("reads the hold rule from the context at the pressed element and cancels past slop", () => {
    const slopPx = vi.fn(() => 3);
    const root = actionRoot(host, { slopPx });
    const element = document.createElement("button");
    host.append(element);
    const activate = vi.fn();
    root.bind({ activate, available: () => true }, element);
    expect(root.resolveHold(element)?.rule).toEqual({ holdMs: 500, slopPx: 3 });
    expect(slopPx).toHaveBeenCalledWith(element);
    pointer("pointerdown", element);
    pointer("pointermove", element, { clientX: 20 });
    vi.advanceTimersByTime(500);
    expect(activate).not.toHaveBeenCalled();
  });

  it("calls beforeHold as a hold fires and cancels a pending hold on subscribe and hiding", () => {
    let invalidate = () => undefined as void;
    const beforeHold = vi.fn();
    const root = actionRoot(host, {
      beforeHold,
      subscribe: (listener) => {
        invalidate = listener;
        return () => undefined;
      },
    });
    const element = document.createElement("button");
    host.append(element);
    const activate = vi.fn();
    root.bind({ activate, available: () => true }, element);
    pointer("pointerdown", element);
    vi.advanceTimersByTime(500);
    expect(beforeHold).toHaveBeenCalledWith(element);
    expect(activate).toHaveBeenCalledOnce();
    pointer("pointerup", element);
    pointer("pointerdown", element);
    invalidate();
    vi.advanceTimersByTime(500);
    expect(activate).toHaveBeenCalledOnce();
    pointer("pointerup", element);
    pointer("pointerdown", element);
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(500);
    expect(activate).toHaveBeenCalledOnce();
  });

  it("leaves a nested root's subtree to it and holds it to every root above", () => {
    const outer = actionRoot();
    const inner = document.createElement("section");
    host.append(inner);
    let innerCurrent = true;
    const nested = actionRoot(inner, { current: () => innerCurrent });
    const element = document.createElement("button");
    inner.append(element);
    const activate = vi.fn();
    nested.bind({ activate, available: () => true }, element);
    expect(outer.resolveHold(element)).toBeNull();
    expect(nested.resolveHold(element)).not.toBeNull();
    expect(actionRootOf(element)).toBe(nested);
    current = false;
    expect(nested.resolveHold(element)).toBeNull();
    current = true;
    innerCurrent = false;
    expect(nested.resolveHold(element)).toBeNull();
    innerCurrent = true;
    const shared = document.createElement("div");
    const control = document.createElement("button");
    shared.append(control);
    inner.append(shared);
    outer.bind({ activate, available: () => true }, control);
    expect(outer.resolveHold(control)).toBeNull();
    expect(nested.resolveHold(control)).not.toBeNull();
    const release = outer.share(shared);
    expect(outer.resolveHold(control)).not.toBeNull();
    expect(nested.resolveHold(control)).toBeNull();
    outer.assertBound();
    // Released, the scope is the nested root's again, and so is the control outer bound.
    release();
    expect(outer.resolveHold(control)).toBeNull();
    expect(nested.resolveHold(control)).not.toBeNull();
    outer.assertBound();
  });

  it("owns root-free bindings made before any root by the root above them at each press", () => {
    // The order a game that builds views before their roots uses: controls, then the root.
    const run = vi.fn();
    const own = vi.fn();
    const viewAction = vi.fn();
    const element = document.createElement("div");
    element.setAttribute("role", "button");
    const copy = document.createElement("button");
    copy.addEventListener("click", own);
    const view = createButton(document, {
      content: { kind: "text", label: "Mute" },
      getAction: () => ({ activate: viewAction }),
      rule: { holdMs: 900, slopPx: 1 },
    });
    const stops = [
      bindAction({ activate: run, available: () => true }, element),
      bindHoldAction({ activate: own, available: () => true, element: copy }),
      bindActionView(view),
    ];
    expect(() => bindAction({ activate: run, available: () => true }, element)).toThrow(
      "one action binding",
    );
    host.append(element, copy, view.element);
    // No root above them: each acts on its own, its keys as before and its holds at the Kit's.
    click(element, 0);
    click(copy, 0);
    click(view.element, 0);
    expect([run, own, viewAction].map((spy) => spy.mock.calls.length)).toEqual([1, 1, 1]);
    for (const target of [element, copy, view.element]) {
      expect(hold(target).defaultPrevented).toBe(true);
    }
    expect([run, own, viewAction].map((spy) => spy.mock.calls.length)).toEqual([2, 2, 2]);
    const first = actionRoot(host, { slopPx: () => 4 });
    expect(actionRootOf(element)).toBe(first);
    expect(first.resolveHold(view.element)?.rule).toEqual({ holdMs: 500, slopPx: 4 });
    first.assertBound();
    current = false;
    for (const target of [element, copy, view.element]) {
      expect(click(target, 0).defaultPrevented).toBe(target !== element);
      tap(target);
      hold(target);
      expect(first.resolveForeground(target)).toBeNull();
    }
    expect([run, own, viewAction].map((spy) => spy.mock.calls.length)).toEqual([2, 2, 2]);
    current = true;
    hold(element);
    hold(copy);
    tap(view.element);
    expect([run, own, viewAction].map((spy) => spy.mock.calls.length)).toEqual([3, 3, 3]);
    // A rebuilt root owns them in turn; the disposed one ended none of them.
    first.dispose();
    const second = actionRoot();
    expect(actionRootOf(copy)).toBe(second);
    second.assertBound();
    const scope = gate.open();
    expect(click(copy, 0).defaultPrevented).toBe(true);
    click(element, 0);
    expect(second.resolveHold(view.element)).toBeNull();
    scope.close();
    click(element, 0);
    expect(run).toHaveBeenCalledTimes(4);
    for (const stop of stops) {
      stop();
    }
    expect(second.resolveHold(view.element)).toBeNull();
    expect(() => second.assertBound()).toThrow("no action binding");
  });

  it("holds a root-free binding with no root above it once, at the Kit's rule or its own", () => {
    const activate = vi.fn();
    const held = vi.fn();
    const element = document.createElement("div");
    element.setAttribute("role", "button");
    const own = document.createElement("button");
    host.append(element, own);
    const stops = [
      bindAction({ activate, available: () => true, hold: held }, element),
      bindHoldAction(
        { holdMs: 800, slopPx: () => 2 },
        { activate, available: () => true, element: own },
      ),
    ];
    expect(DEFAULT_HOLD_MS).toBe(500);
    // The Kit's 500 ms: not before it, once at it, and its release click does nothing.
    pointer("pointerdown", element);
    vi.advanceTimersByTime(499);
    expect(held).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(held).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(2000);
    pointer("pointerup", element);
    expect(click(element).defaultPrevented).toBe(true);
    expect([activate, held].map((spy) => spy.mock.calls.length)).toEqual([0, 1]);
    // A tap and a key act once each through the binding's click.
    tap(element);
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    // Within the Kit's 10 px slop the press holds; past it, it does not.
    pointer("pointerdown", element);
    pointer("pointermove", element, { clientX: 8 + DEFAULT_SLOP_PX });
    vi.advanceTimersByTime(500);
    pointer("pointerup", element);
    pointer("pointerdown", element);
    pointer("pointermove", element, { clientX: 9 + DEFAULT_SLOP_PX });
    vi.advanceTimersByTime(500);
    pointer("pointerup", element);
    expect(held).toHaveBeenCalledTimes(2);
    // The binding's own rule: 800 ms, and 2 px of slop.
    own.addEventListener("click", activate);
    activate.mockClear();
    expect(hold(own).defaultPrevented).toBe(false);
    expect(activate).toHaveBeenCalledOnce();
    pointer("pointerdown", own);
    vi.advanceTimersByTime(800);
    pointer("pointerup", own);
    expect(click(own).defaultPrevented).toBe(true);
    expect(activate).toHaveBeenCalledTimes(2);
    pointer("pointerdown", own);
    pointer("pointermove", own, { clientX: 11 });
    vi.advanceTimersByTime(800);
    pointer("pointerup", own);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(() => bindAction({ holdMs: -1 }, { activate, available: () => true }, host)).toThrow(
      RangeError,
    );
    for (const stop of stops) {
      stop();
    }
    // Unbound, a press holds nothing.
    pointer("pointerdown", element);
    vi.advanceTimersByTime(500);
    pointer("pointerup", element);
    expect(held).toHaveBeenCalledTimes(2);
  });

  it("leaves a root-free binding's holds to the root above it, never holding twice", () => {
    const root = actionRoot(host, { holdMs: 700 });
    const activate = vi.fn();
    const element = document.createElement("div");
    element.setAttribute("role", "button");
    host.append(element);
    const stop = bindAction({ holdMs: 300 }, { activate, available: () => true }, element);
    // The root's 700 ms, not the binding's 300 ms, and one activation for the press.
    pointer("pointerdown", element);
    vi.advanceTimersByTime(300);
    expect(activate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    pointer("pointerup", element);
    expect(click(element).defaultPrevented).toBe(true);
    expect(activate).toHaveBeenCalledOnce();
    // The root's admission refuses its holds, and the root-free dispatcher takes none instead.
    current = false;
    hold(element);
    vi.advanceTimersByTime(700);
    expect(activate).toHaveBeenCalledOnce();
    current = true;
    // Disposed, the root leaves the binding to hold on its own at its rule.
    root.dispose();
    pointer("pointerdown", element);
    vi.advanceTimersByTime(300);
    pointer("pointerup", element);
    expect(click(element).defaultPrevented).toBe(true);
    expect(activate).toHaveBeenCalledTimes(2);
    stop();
  });

  it("holds only the nearest root-free binding, and one outside a root whose admission is down", () => {
    const outer = document.createElement("div");
    const inner = document.createElement("button");
    const game = document.createElement("section");
    const recovery = document.createElement("button");
    outer.append(inner);
    host.append(outer, game, recovery);
    actionRoot(game);
    const outerAction = vi.fn();
    const innerAction = vi.fn();
    const reload = vi.fn();
    const stops = [
      bindAction({ activate: outerAction, available: () => true }, outer),
      bindAction({ activate: innerAction, available: () => true }, inner),
      bindHoldAction({ activate: reload, available: () => true, element: recovery }),
    ];
    hold(inner);
    expect([outerAction, innerAction].map((spy) => spy.mock.calls.length)).toEqual([0, 1]);
    // The game's root refuses everything, as a crashed game's does; recovery sits outside it.
    current = false;
    gate.open();
    hold(recovery);
    expect(reload).toHaveBeenCalledOnce();
    for (const stop of stops) {
      stop();
    }
  });

  it("moves a root's control under another root with its ancestry", () => {
    const first = document.createElement("section");
    const second = document.createElement("section");
    host.append(first, second);
    let firstCurrent = true;
    let secondCurrent = true;
    const a = actionRoot(first, { current: () => firstCurrent });
    const b = actionRoot(second, { current: () => secondCurrent, slopPx: () => 2 });
    const activate = vi.fn();
    const button = a.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
    });
    const element = document.createElement("button");
    a.bind({ activate, available: () => true }, element);
    second.append(button.element, element);
    expect(actionRootOf(element)).toBe(b);
    expect(a.resolveHold(element)).toBeNull();
    expect(b.resolveHold(button.element)?.rule).toEqual({ holdMs: 500, slopPx: 2 });
    b.assertBound();
    // The root it now sits under admits it; the root that bound it no longer does.
    firstCurrent = false;
    tap(button.element);
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    firstCurrent = true;
    secondCurrent = false;
    expect(tap(button.element).defaultPrevented).toBe(true);
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    secondCurrent = true;
    // Outside every root a root's binding never acts.
    document.body.append(button.element, element);
    expect(click(button.element, 0).defaultPrevented).toBe(true);
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    // The root that made the bindings ends them, wherever they sit.
    second.append(button.element, element);
    a.dispose();
    tap(button.element);
    click(element, 0);
    expect(activate).toHaveBeenCalledTimes(2);
    expect(() => b.assertBound()).toThrow("no action binding");
  });

  it("audits every discrete control in a subtree, attached or not", () => {
    const root = actionRoot();
    const panel = document.createElement("div");
    const button = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate: () => undefined }),
    });
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    label.append(checkbox);
    panel.append(button.element, label);
    root.bind({ activate: () => undefined, available: () => true }, label);
    root.assertBound(panel);
    const stray = document.createElement("span");
    stray.dataset.action = "stray";
    panel.append(stray);
    expect(() => root.assertBound(panel)).toThrow("no action binding");
  });

  it("frees its bindings on disposal", () => {
    const root = actionRoot();
    const activate = vi.fn();
    const button = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
    });
    const element = document.createElement("button");
    host.append(button.element, element);
    root.bind({ activate, available: () => true }, element);
    root.dispose();
    tap(button.element);
    tap(element);
    expect(activate).not.toHaveBeenCalled();
    expect(() => root.assertBound()).toThrow("disposed");
    const next = actionRoot();
    next.bind({ activate, available: () => true }, element);
    tap(element);
    expect(activate).toHaveBeenCalledOnce();
  });

  it("refuses to build a control on a disposed root before it creates one", () => {
    const root = actionRoot();
    root.dispose();
    const made = vi.spyOn(document, "createElement");
    const getAction = () => null;
    expect(() => root.button({ content: { kind: "text", label: "Play" }, getAction })).toThrow(
      "disposed",
    );
    expect(() => root.formRow({ getAction, label: "Sound" })).toThrow("disposed");
    expect(() =>
      root.pager({
        countText: () => "",
        labels: { next: "Next", previous: "Previous" },
        state: () => ({ next: true, page: 0, pages: 2, previous: false }),
        step: () => undefined,
      }),
    ).toThrow("disposed");
    expect(made).not.toHaveBeenCalled();
  });

  it("binds a pager's steps, a form row, a HUD disc and a close button", () => {
    const root = actionRoot();
    const state = { next: true, page: 0, pages: 2, previous: false };
    const step = vi.fn();
    const pager = root.pager({
      countText: ({ page, pages }) => `${page + 1} / ${pages}`,
      labels: { next: "Next", previous: "Previous" },
      state: () => state,
      step,
    });
    const run = vi.fn();
    const row = root.formRow({ getAction: () => ({ activate: run }), label: "Sound" });
    const disc = root.hudDisc({
      getAction: () => ({ activate: run }),
      name: "Use",
      size: "small",
      sizes: { small: { face: 24, icon: 16 } },
    });
    host.append(pager.element, row.element, disc.element);
    hold(pager.next.element);
    expect(step).toHaveBeenCalledExactlyOnceWith(1);
    tap(row.element);
    hold(disc.element);
    expect(run).toHaveBeenCalledTimes(2);
    const close = root.closeButton({ getAction: () => ({ activate: run }), name: "Close" });
    host.append(close.element);
    expect(close.element.classList).toContain("ui-close-button");
    expect(close.element.getAttribute("aria-label")).toBe("Close");
    tap(close.element);
    expect(run).toHaveBeenCalledTimes(3);
    root.assertBound();
    pager.dispose();
    expect(() => root.assertBound()).toThrow("no action binding");
  });

  it("binds a factory's original action without a second click listener", () => {
    const root = actionRoot();
    const element = document.createElement("button");
    const activate = vi.fn();
    element.addEventListener("click", activate);
    host.append(element);
    const stop = root.bindHoldAction({ activate, available: () => true, element });
    tap(element);
    expect(activate).toHaveBeenCalledOnce();
    hold(element);
    expect(activate).toHaveBeenCalledTimes(2);
    stop();
    expect(root.resolveHold(element)).toBeNull();
  });

  it("admits a late-bound view's native clicks as it admits a root-built one's", () => {
    const activate = vi.fn();
    const view = createButton(document, {
      content: { kind: "text", label: "Mute" },
      getAction: () => ({ activate }),
      rule: { holdMs: 500, slopPx: 5 },
    });
    host.append(view.element);
    const root = actionRoot();
    const built = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
    });
    host.append(built.element);
    const stop = root.bindView(view);
    const refused = () => {
      for (const element of [view.element, built.element]) {
        expect(tap(element).defaultPrevented).toBe(true);
        expect(click(element, 0).defaultPrevented).toBe(true);
      }
      expect(activate).not.toHaveBeenCalled();
    };
    current = false;
    refused();
    current = true;
    const scope = gate.open();
    refused();
    scope.close();
    host.hidden = true;
    refused();
    host.hidden = false;
    const outside = document.createElement("div");
    document.body.append(outside);
    outside.append(view.element, built.element);
    refused();
    host.append(view.element, built.element);
    tap(view.element);
    click(view.element, 0);
    tap(built.element);
    expect(activate).toHaveBeenCalledTimes(3);
    stop();
    current = false;
    click(view.element, 0);
    expect(activate).toHaveBeenCalledTimes(4);
  });

  it("refuses an element-answered click the root does not admit", () => {
    const root = actionRoot();
    const element = document.createElement("button");
    const activate = vi.fn();
    element.addEventListener("click", activate);
    host.append(element);
    root.bindHoldAction({ activate, available: () => true, element });
    current = false;
    expect(click(element, 0).defaultPrevented).toBe(true);
    tap(element);
    expect(activate).not.toHaveBeenCalled();
    current = true;
    click(element, 0);
    expect(activate).toHaveBeenCalledOnce();
  });

  it("leaves pointer taps and holds of a caller-owned control to the caller", () => {
    const root = actionRoot();
    const element = document.createElement("button");
    host.append(element);
    const activate = vi.fn();
    root.bind({ activate, available: () => true, pointer: "caller" }, element);
    expect(root.resolveHold(element)).toBeNull();
    tap(element);
    expect(activate).not.toHaveBeenCalled();
    click(element, 0);
    expect(activate).toHaveBeenCalledOnce();
  });

  it("leaves a caller-owned view's pointer presses to the caller and keeps its key action", () => {
    const activate = vi.fn();
    const view = (label: string) =>
      createButton(document, {
        content: { kind: "text", label },
        getAction: () => ({ activate }),
        rule: { holdMs: 500, slopPx: 5 },
      });
    // Bound before its root, as a scene's choice button is, and through a root and its factory.
    const late = view("Choose");
    const stop = bindActionView({ pointer: "caller" }, late);
    host.append(late.element);
    const root = actionRoot();
    const bound = view("Pick");
    root.bindView({ pointer: "caller" }, bound);
    const built = root.button({
      content: { kind: "text", label: "Play" },
      getAction: () => ({ activate }),
      pointer: "caller",
    });
    host.append(bound.element, built.element);
    for (const element of [late.element, bound.element, built.element]) {
      expect(root.resolveHold(element)).toBeNull();
      expect(tap(element).defaultPrevented).toBe(true);
      hold(element);
      expect(activate).not.toHaveBeenCalled();
      const key = root.resolveForeground(element)!;
      expect(key.native).toBe(true);
      key.activate();
      click(element, 0);
      expect(activate).toHaveBeenCalledTimes(2);
      activate.mockClear();
    }
    stop();
    root.bindView(late);
    expect(root.resolveHold(late.element)).not.toBeNull();
  });

  describe("pointer release", () => {
    let hit: Element | null;
    beforeEach(() => {
      Object.defineProperty(document, "elementFromPoint", {
        configurable: true,
        value: () => hit,
      });
    });
    afterEach(() => {
      Reflect.deleteProperty(document, "elementFromPoint");
    });

    it("activates on release, maps a surface's point and consumes the owned click", () => {
      const onPressChange = vi.fn();
      const root = actionRoot(host, { pointerRelease: { onPressChange } });
      const surface = document.createElement("div");
      const chip = document.createElement("button");
      surface.append(chip);
      host.append(surface);
      const select = vi.fn();
      const run = vi.fn();
      root.bind(
        {
          activate: select,
          available: () => true,
          hitTarget: "self",
          resolvePointer: () => chip,
        },
        surface,
      );
      root.bind({ activate: run, available: () => true }, chip);
      hit = surface;
      // The release activates the mapped chip. The surface's own listener answers no pointer click.
      tap(surface);
      expect(run).toHaveBeenCalledOnce();
      expect(select).not.toHaveBeenCalled();
      expect(onPressChange).toHaveBeenNthCalledWith(1, chip);
      expect(onPressChange).toHaveBeenLastCalledWith(null);
      hit = chip;
      expect(tap(chip).defaultPrevented).toBe(true);
      expect(run).toHaveBeenCalledTimes(2);
      click(chip, 0);
      expect(run).toHaveBeenCalledTimes(3);
    });
  });
});
