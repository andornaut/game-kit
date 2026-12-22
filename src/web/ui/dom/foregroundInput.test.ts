// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../input/modalInput.ts";
import { mountLoadingFailure } from "../../progress/dom/loadingFailure.ts";
import { createButton } from "./controls/button.ts";
import { createFormRow } from "./controls/formRow.ts";
import { createModalLayer } from "./dialogs/modalLayer.ts";
import { trackInputModality } from "./focusModality.ts";
import {
  bindForegroundInput,
  type ForegroundInputOptions,
  KEY_PRESS_CUE_MS,
} from "./foregroundInput.ts";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  trackInputModality(document)();
  document.body.replaceChildren();
  vi.useRealTimers();
});

function key(
  value: string,
  init: KeyboardEventInit = {},
  type = "keydown",
  target = document.activeElement ?? document.body,
) {
  const event = new KeyboardEvent(type, { bubbles: true, cancelable: true, key: value, ...init });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

function pointer(type: string, target: Element, init: PointerEventInit = {}, timeStamp?: number) {
  const event = new PointerEvent(type, {
    bubbles: true,
    button: 2,
    cancelable: true,
    clientX: 30,
    clientY: 20,
    isPrimary: true,
    pointerId: 1,
    pointerType: "mouse",
    ...init,
  });
  if (timeStamp !== undefined) {
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
  }
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

function fixture(options: ForegroundInputOptions = {}) {
  const gameEscape = vi.fn();
  const input = bindForegroundInput({ gameEscape: () => gameEscape, ...options }, document);
  cleanups.push(input.dispose);
  const root = document.createElement("main");
  document.body.append(root);
  return { gameEscape, input, root };
}

function control(root: HTMLElement, activate = vi.fn(), available = () => true) {
  const element = document.createElement("button");
  root.append(element);
  return { activate, available, element };
}

describe("foreground input", () => {
  it("navigates a page and uses one guarded factory action per press before document capture", () => {
    const { input, root } = fixture();
    const act = vi.fn();
    const delegatedClick = vi.fn();
    const world = vi.fn();
    let id = 0;
    let available = true;
    const button = createButton(document, {
      content: { kind: "text", label: "Use" },
      getAction: () => ({ activate: act, identity: id }),
      getState: () => ({ availability: { kind: available ? "available" : "disabled" } }),
      rule: { holdMs: 500, slopPx: 10 },
    });
    const previous = control(root);
    root.append(button.element);
    const resolve = (target: EventTarget) =>
      button.element.contains(target as Node) ? button.foregroundAction() : null;
    input.register({ resolve, root });
    root.addEventListener("click", delegatedClick);
    document.addEventListener("keydown", world, true);
    cleanups.push(() => document.removeEventListener("keydown", world, true));

    previous.element.focus();
    for (const [forward, reverse] of [
      ["d", "a"],
      ["j", "k"],
      ["s", "w"],
      ["l", "h"],
      ["ArrowRight", "ArrowLeft"],
    ]) {
      expect(key(forward!)).toBe(true);
      expect(document.activeElement).toBe(button.element);
      expect(key(reverse!)).toBe(true);
      expect(document.activeElement).toBe(previous.element);
    }
    expect(key("Tab")).toBe(false);
    button.element.focus();
    world.mockClear();
    for (const press of ["e", "f"]) {
      expect(key(press)).toBe(true);
      expect(key(press, { repeat: true })).toBe(true);
      expect(key(press, {}, "keypress")).toBe(true);
      expect(key(press, {}, "keyup")).toBe(true);
    }
    for (const press of ["Enter", " "]) {
      expect(key(press)).toBe(false);
      expect(key(press, { repeat: true })).toBe(true);
      expect(key(press, {}, "keypress")).toBe(false);
      expect(key(press, {}, "keyup")).toBe(false);
    }
    expect(act).toHaveBeenCalledTimes(2);
    expect(world).not.toHaveBeenCalled();
    expect(delegatedClick).not.toHaveBeenCalled();

    const stale = button.foregroundAction()!;
    id += 1;
    expect(stale.available()).toBe(false);
    stale.activate();
    available = false;
    expect(key("e")).toBe(true);
    expect(act).toHaveBeenCalledTimes(2);
    expect(pointer("pointerdown", button.element)).toBe(false);
    button.dispose();
  });

  it("routes neutral Escape through top Skip, blocking choice, caller X and game entry", () => {
    const { gameEscape, input, root } = fixture();
    const page = document.createElement("section");
    const stack = document.createElement("div");
    const dialog = document.createElement("article");
    const choice = document.createElement("article");
    root.append(page, stack);
    stack.append(dialog, choice);
    const stageX = control(
      page,
      vi.fn(() => stopPage()),
    );
    const stopPage = input.register({ dismiss: () => stageX, root: page });
    stageX.element.focus();
    const layer = createModalLayer(root, input);
    cleanups.push(layer.dispose);
    const x = control(
      dialog,
      vi.fn(() => closeDialog()),
    );
    const skip = control(
      dialog,
      vi.fn(() => closeDialog()),
    );
    const closeDialog = layer.open(
      {
        focus: skip.element,
        foreground: { dismiss: () => x, skip: () => skip },
        isolation: "dialog",
      },
      dialog,
    );
    const closeChoice = layer.open({ isolation: "dialog" }, choice);
    const escape = (init?: KeyboardEventInit, type?: string) =>
      key("Escape", { code: "Escape", ...init }, type);
    const world = vi.fn();
    document.addEventListener("keydown", world, true);
    cleanups.push(() => document.removeEventListener("keydown", world, true));

    expect(escape()).toBe(true);
    expect(skip.activate).not.toHaveBeenCalled();
    expect(x.activate).not.toHaveBeenCalled();
    expect(gameEscape).not.toHaveBeenCalled();
    expect(escape({}, "keyup")).toBe(true);
    closeChoice();
    skip.element.blur();
    expect(document.activeElement).toBe(document.body);
    expect(escape()).toBe(true);
    expect(skip.activate).toHaveBeenCalledOnce();
    expect(x.activate).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(stageX.element);
    expect(escape({ repeat: true })).toBe(true);
    expect(escape({}, "keyup")).toBe(true);
    expect(stageX.activate).not.toHaveBeenCalled();
    expect(escape()).toBe(true);
    expect(stageX.activate).toHaveBeenCalledOnce();
    expect(escape({ repeat: true })).toBe(true);
    expect(escape({}, "keyup")).toBe(true);
    expect(gameEscape).not.toHaveBeenCalled();
    expect(escape()).toBe(true);
    expect(gameEscape).toHaveBeenCalledOnce();
    expect(world).not.toHaveBeenCalled();
  });

  it("falls back from an unavailable Skip and rechecks a captured modal guard before dispatch", () => {
    const { input, root } = fixture();
    const modal = createModalInputGate();
    const gate = modal.open();
    let drawn: number | null = null;
    const skip = control(root);
    const dismiss = control(root);
    skip.element.hidden = true;
    const stop = input.register({
      dismiss: () => dismiss,
      guard: { gate, tapGuard: { drawnMs: () => drawn, guardMs: 0 } },
      root,
      skip: () => skip,
    });
    expect(key("Escape")).toBe(true);
    expect(dismiss.activate).not.toHaveBeenCalled();
    drawn = 0;
    expect(key("Escape", { repeat: true })).toBe(true);
    expect(dismiss.activate).not.toHaveBeenCalled();
    key("Escape", {}, "keyup");
    expect(key("Escape")).toBe(true);
    expect(dismiss.activate).toHaveBeenCalledOnce();
    key("Escape", {}, "keyup");
    stop();

    const action = control(root, vi.fn(), () => {
      modal.open().close();
      return true;
    });
    input.register({ guard: { gate }, resolve: () => action, root });
    action.element.focus();
    expect(key("Enter")).toBe(true);
    expect(action.activate).not.toHaveBeenCalled();
  });

  it("keeps editor, composition, modifiers, slider defaults and a modal's Tab path", () => {
    const { input, root } = fixture();
    const dialog = document.createElement("article");
    root.append(dialog);
    const first = control(dialog);
    const editor = document.createElement("input");
    const slider = document.createElement("div");
    slider.tabIndex = 0;
    slider.setAttribute("role", "slider");
    slider.addEventListener("keydown", (event) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
      }
    });
    dialog.append(editor, slider);
    const layer = createModalLayer(root, input);
    cleanups.push(layer.dispose);
    const close = vi.fn();
    layer.open({ close, focus: first.element, isolation: "dialog" }, dialog);

    expect(key("Tab")).toBe(true);
    expect(document.activeElement).toBe(editor);
    expect(key("Escape")).toBe(false);
    expect(key("e")).toBe(false);
    expect(close).not.toHaveBeenCalled();
    expect(key("Tab")).toBe(true);
    expect(document.activeElement).toBe(slider);
    expect(key("ArrowRight")).toBe(true);
    expect(document.activeElement).toBe(slider);
    // The slider owns its horizontal letters; up and down keys move focus off it.
    expect(key("d", { code: "KeyD" })).toBe(false);
    expect(key("h", { code: "KeyH" })).toBe(false);
    expect(document.activeElement).toBe(slider);
    expect(key("ArrowUp", { code: "ArrowUp" })).toBe(true);
    expect(document.activeElement).toBe(editor);
    slider.focus();
    expect(key("j", { code: "KeyJ" })).toBe(true);
    expect(document.activeElement).not.toBe(slider);
    slider.focus();
    expect(key("w", { isComposing: true })).toBe(false);
    expect(key("w", { ctrlKey: true })).toBe(false);
    expect(key("Tab", { shiftKey: true })).toBe(true);
    expect(document.activeElement).toBe(editor);
  });

  it("lets the nearest contenteditable attribute decide text entry for keys and secondary presses", () => {
    const { input, root } = fixture();
    const editor = document.createElement("div");
    editor.contentEditable = "true";
    const island = document.createElement("span");
    island.contentEditable = "false";
    const nested = document.createElement("span");
    nested.contentEditable = "true";
    root.append(editor);
    editor.append(island);
    const free = control(island);
    island.append(nested);
    const typed = control(nested);
    input.register({
      resolve: (target) => [free, typed].find(({ element }) => element.contains(target as Node)),
      root,
    });

    free.element.focus();
    expect(key("e")).toBe(true);
    expect(free.activate).toHaveBeenCalledOnce();
    expect(pointer("pointerdown", free.element)).toBe(false);
    expect(pointer("contextmenu", free.element)).toBe(true);
    typed.element.focus();
    expect(key("e")).toBe(false);
    expect(typed.activate).not.toHaveBeenCalled();
    expect(pointer("pointerdown", typed.element, { pointerId: 2 })).toBe(false);
    expect(pointer("contextmenu", typed.element, { pointerId: 2 })).toBe(false);
  });

  it("owns only eligible secondary gestures, including release on a removed action", () => {
    const { input, root } = fixture();
    const bottom = control(root);
    const panel = document.createElement("section");
    root.append(panel);
    const action = control(
      panel,
      vi.fn(() => {
        stop();
        panel.remove();
      }),
    );
    const icon = document.createElement("span");
    action.element.append(icon);
    const disabled = control(panel);
    disabled.element.disabled = true;
    const stop = input.register({
      layer: "modal",
      resolve: (target) =>
        [action, disabled].find(({ element }) => element.contains(target as Node)),
      root: panel,
    });
    input.register({ resolve: () => bottom, root });

    expect(pointer("pointerdown", bottom.element)).toBe(false);
    expect(pointer("contextmenu", bottom.element)).toBe(false);
    expect(pointer("pointerdown", disabled.element)).toBe(false);
    expect(pointer("contextmenu", disabled.element)).toBe(false);
    expect(pointer("pointerdown", icon, { button: 0 })).toBe(false);
    expect(pointer("pointerdown", icon, { pointerType: "touch" })).toBe(false);
    expect(pointer("pointerdown", icon, { isPrimary: false })).toBe(false);
    expect(pointer("pointerdown", icon, { shiftKey: true })).toBe(false);
    expect(pointer("contextmenu", icon, { shiftKey: true })).toBe(false);
    expect(pointer("pointerdown", icon)).toBe(false);
    expect(pointer("contextmenu", icon)).toBe(true);
    expect(action.activate).not.toHaveBeenCalled();
    expect(pointer("pointerup", icon, {}, 100)).toBe(true);
    expect(action.activate).toHaveBeenCalledOnce();
    expect(pointer("auxclick", bottom.element, { pointerId: 2 }, 100)).toBe(false);
    expect(pointer("auxclick", bottom.element, {}, 100)).toBe(true);
    expect(pointer("contextmenu", bottom.element, {}, 100)).toBe(false);
    expect(bottom.activate).not.toHaveBeenCalled();
    expect(disabled.activate).not.toHaveBeenCalled();
  });

  it("cancels secondary release after cancel, drag, guard revision or same-element replacement", () => {
    const { input, root } = fixture();
    const first = control(root);
    const second = { ...first, activate: vi.fn() };
    const modal = createModalInputGate();
    const gate = modal.open();
    let current = first;
    input.register({ guard: { gate }, resolve: () => current, root });
    const { element } = first;
    const breakGesture = [
      () => pointer("pointercancel", element),
      () => pointer("pointermove", element, { buttons: 2, clientX: 45 }),
      () => pointer("pointermove", element, { buttons: 3 }),
      () => {
        current = second;
      },
      () => modal.open().close(),
      () => {
        const overlay = document.createElement("section");
        root.append(overlay);
        input.register({ layer: "modal", root: overlay })();
      },
    ];
    for (const interrupt of breakGesture) {
      current = first;
      pointer("pointerdown", element);
      interrupt();
      expect(pointer("pointerup", element, {}, 200)).toBe(false);
      expect(pointer("contextmenu", element, {}, 200)).toBe(false);
    }
    expect(first.activate).not.toHaveBeenCalled();
    expect(second.activate).not.toHaveBeenCalled();
  });

  it("matches a late MouseEvent menu by release time and target, and expires missing native events", () => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const action = control(root);
    const other = control(root);
    input.register({ resolve: () => action, root });
    const menu = (target: Element, timeStamp: number) => {
      const event = new MouseEvent("contextmenu", {
        bubbles: true,
        button: 2,
        cancelable: true,
        clientX: 30,
        clientY: 20,
      });
      Object.defineProperty(event, "timeStamp", { value: timeStamp });
      return !target.dispatchEvent(event);
    };
    pointer("pointerdown", action.element);
    expect(pointer("pointerup", action.element, {}, 300)).toBe(true);
    expect(menu(other.element, 300)).toBe(false);
    expect(menu(action.element, 301)).toBe(false);
    expect(menu(action.element, 300)).toBe(true);
    expect(menu(action.element, 300)).toBe(false);

    pointer("pointerdown", action.element);
    expect(pointer("pointerup", action.element, {}, 400)).toBe(true);
    vi.runOnlyPendingTimers();
    expect(menu(action.element, 400)).toBe(false);
    expect(pointer("auxclick", action.element, {}, 400)).toBe(false);
    expect(action.activate).toHaveBeenCalledTimes(2);
  });

  it("cancels a native Space release when the resolver replaces the action on the same button", () => {
    const { input, root } = fixture();
    const first = { ...control(root), native: true as const };
    const second = { ...first, activate: vi.fn() };
    let current = first;
    input.register({ resolve: () => current, root });
    first.element.focus();
    expect(key(" ")).toBe(false);
    current = second;
    expect(key(" ", {}, "keyup")).toBe(true);
    expect(key(" ")).toBe(false);
    expect(key(" ", {}, "keyup")).toBe(false);
  });

  it("lets only Escape pass through a ready transparent surface", () => {
    const { gameEscape, input, root } = fixture();
    const dismiss = control(root);
    const stopLower = input.register({ dismiss: () => dismiss, root });
    const upper = document.createElement("div");
    root.append(upper);
    let ready = true;
    input.register({ escape: "pass-through", ready: () => ready, root: upper });
    dismiss.element.focus();
    expect(key("e")).toBe(true);
    expect(dismiss.activate).not.toHaveBeenCalled();
    expect(key("Escape")).toBe(true);
    expect(dismiss.activate).toHaveBeenCalledOnce();
    stopLower();
    ready = false;
    expect(key("Escape")).toBe(true);
    expect(gameEscape).not.toHaveBeenCalled();
    ready = true;
    expect(key("Escape")).toBe(true);
    expect(gameEscape).toHaveBeenCalledOnce();
    expect(key("Escape", { repeat: true })).toBe(true);
    expect(key("Escape", {}, "keyup")).toBe(true);
    expect(gameEscape).toHaveBeenCalledOnce();
  });

  it("keeps a Retry press owned across busy disable, a new attempt, disposal and focus return", async () => {
    const { input, root } = fixture();
    const opener = control(root);
    input.register({ resolve: () => opener, root });
    let finish!: () => void;
    const onRetry = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const view = mountLoadingFailure({ foregroundInput: input, onRetry }, root);
    const failed = { attempt: 1, error: undefined, kind: "failed" } as const;
    view.update(failed);
    const retry = view.element.querySelector("button")!;
    retry.focus();
    expect(key("e")).toBe(true);
    expect(onRetry).toHaveBeenCalledOnce();
    expect(retry.disabled).toBe(true);
    expect(pointer("pointerdown", retry)).toBe(false);
    view.update({ ...failed, attempt: 2 });
    expect(retry.disabled).toBe(true);
    finish();
    await Promise.resolve();
    expect(retry.disabled).toBe(false);
    view.dispose();
    opener.element.focus();
    expect(key("e", { repeat: true })).toBe(true);
    expect(key("e", {}, "keyup")).toBe(true);
    expect(opener.activate).not.toHaveBeenCalled();
    expect(key("e")).toBe(true);
    expect(opener.activate).toHaveBeenCalledOnce();
  });
});

it("paints the current form row for native Enter and Space without synthesizing activation", () => {
  vi.useFakeTimers();
  const { input, root } = fixture();
  const act = vi.fn();
  const row = createFormRow(document, {
    getAction: () => ({ activate: act }),
    label: "Music",
    pressFeedback: "owned",
    rule: { holdMs: 500, slopPx: 8 },
    switch: true,
  });
  cleanups.push(row.dispose);
  root.append(row.element);
  input.register({ resolve: () => row.foregroundAction(), root });
  row.element.focus();
  for (const value of ["Enter", " "]) {
    act.mockClear();
    expect(key(value)).toBe(false);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    expect(act).not.toHaveBeenCalled();
    // happy-dom doesn't perform the browser's native key default.
    if (value === "Enter") {
      row.element.click();
    }
    expect(key(value, { repeat: true })).toBe(true);
    expect(key(value, {}, "keyup")).toBe(false);
    // A quick press keeps its cue up for the cue time, Space's click included.
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    if (value === " ") {
      row.element.click();
    }
    expect(act).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS - 1);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(false);
  }
});

it("clears Space paint and rejects the stale native release after scope or readiness changes", () => {
  const { input, root } = fixture();
  const act = vi.fn();
  let ready = true;
  const view = createButton(document, {
    content: { kind: "text", label: "Use" },
    getAction: () => ({ activate: act }),
    pressFeedback: "owned",
    rule: { holdMs: 500, slopPx: 8 },
  });
  cleanups.push(view.dispose);
  root.append(view.element);
  const unregister = input.register({ ready: () => ready, resolve: view.foregroundAction, root });
  view.element.focus();
  expect(key(" ")).toBe(false);
  expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
  ready = false;
  input.refresh();
  expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  ready = true;
  expect(key(" ", {}, "keyup")).toBe(true);
  expect(key(" ")).toBe(false);
  const modal = document.createElement("aside");
  document.body.append(modal);
  input.register({ layer: "modal", root: modal })();
  expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  expect(key(" ", {}, "keyup")).toBe(true);
  expect(key(" ")).toBe(false);
  unregister();
  expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  expect(key(" ", {}, "keyup")).toBe(true);
  expect(act).not.toHaveBeenCalled();
});

it("clears held keyboard paint on focus loss, window blur and router disposal", () => {
  const { input, root } = fixture();
  const view = createButton(document, {
    content: { kind: "text", label: "Use" },
    getAction: () => ({ activate: vi.fn() }),
    pressFeedback: "owned",
    rule: { holdMs: 500, slopPx: 8 },
  });
  cleanups.push(view.dispose);
  root.append(view.element);
  input.register({ resolve: view.foregroundAction, root });
  for (const cancel of [
    () => view.element.blur(),
    () => window.dispatchEvent(new Event("blur")),
    () => input.dispose(),
  ]) {
    view.element.focus();
    expect(key(" ")).toBe(false);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    cancel();
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
    key(" ", {}, "keyup", view.element);
  }
});

it.each(["Enter", " "])("keeps native %s when admitted feedback declines paint", (value) => {
  const { input, root } = fixture();
  const action = {
    ...control(root),
    beginPressFeedback: vi.fn(() => undefined),
    native: true as const,
  };
  action.element.addEventListener("click", action.activate);
  input.register({ resolve: () => action, root });
  action.element.focus();
  expect(key(value)).toBe(false);
  expect(action.beginPressFeedback).toHaveBeenCalledOnce();
  if (value === "Enter") {
    action.element.click();
  }
  expect(key(value, {}, "keyup")).toBe(false);
  if (value === " ") {
    action.element.click();
  }
  expect(action.activate).toHaveBeenCalledOnce();
});

it.each(["start", "release"] as const)(
  "blocks native Space when feedback %s after the cue time changes the admitted action",
  (phase) => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const original = control(root);
    let identity = "original";
    const replace = () => {
      identity = "replacement";
    };
    const end = vi.fn(() => {
      if (phase === "release") {
        replace();
      }
    });
    const begin = () => {
      if (phase === "start") {
        replace();
      }
      return end;
    };
    input.register({
      resolve: () => ({ ...original, beginPressFeedback: begin, identity, native: true }),
      root,
    });
    original.element.focus();
    expect(key(" ")).toBe(phase === "start");
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(key(" ", {}, "keyup")).toBe(true);
    expect(end).toHaveBeenCalledOnce();
    expect(original.activate).not.toHaveBeenCalled();
  },
);

it.each(["Enter", " ", "e"])(
  "paints a semantic form row and activates %s once on keydown",
  (value) => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const native = vi.fn();
    const row = createFormRow(document, {
      getAction: () => ({ activate: native }),
      label: "Invincibility",
      pressFeedback: "owned",
      rule: { holdMs: 500, slopPx: 8 },
      switch: true,
    });
    cleanups.push(row.dispose);
    root.append(row.element);
    const activate = vi.fn(() => {
      expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    });
    input.register({
      resolve: () => ({
        activate,
        available: () => true,
        beginPressFeedback: row.foregroundAction()!.beginPressFeedback!,
        element: row.element,
        identity: "invincibility",
      }),
      root,
    });
    row.element.focus();
    expect(key(value)).toBe(true);
    expect(activate).toHaveBeenCalledOnce();
    expect(key(value, {}, "keypress")).toBe(true);
    expect(key(value, { repeat: true })).toBe(true);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    expect(key(value, {}, "keyup")).toBe(true);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(true);
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(row.element.hasAttribute("data-ui-pressed")).toBe(false);
    expect(activate).toHaveBeenCalledOnce();
    expect(native).not.toHaveBeenCalled();
  },
);

it.each(["identity", "readiness", "modal scope"] as const)(
  "settles semantic paint on %s invalidation without activating again",
  (loss) => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const action = control(root);
    const end = vi.fn();
    const begin = vi.fn(() => end);
    let identity = 0;
    let ready = true;
    input.register({
      ready: () => ready,
      resolve: () => ({ ...action, beginPressFeedback: begin, identity }),
      root,
    });
    action.element.focus();
    expect(key(" ")).toBe(true);
    expect(begin).toHaveBeenCalledOnce();
    expect(action.activate).toHaveBeenCalledOnce();
    if (loss === "modal scope") {
      const modal = document.createElement("aside");
      document.body.append(modal);
      input.register({ layer: "modal", root: modal })();
    } else {
      identity += loss === "identity" ? 1 : 0;
      ready = loss !== "readiness";
      input.refresh();
    }
    // The activated press keeps its cue up for the cue time.
    expect(end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(end).toHaveBeenCalledOnce();
    expect(key(" ", { repeat: true })).toBe(true);
    expect(key(" ", {}, "keyup")).toBe(true);
    expect(end).toHaveBeenCalledOnce();
    expect(action.activate).toHaveBeenCalledOnce();
  },
);

it.each(["e", "f"])(
  "paints the default %s alias on a Kit button and activates on keydown",
  (value) => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const activate = vi.fn();
    const view = createButton(document, {
      content: { kind: "text", label: "Use" },
      getAction: () => ({ activate }),
      pressFeedback: "owned",
      rule: { holdMs: 500, slopPx: 8 },
    });
    cleanups.push(view.dispose);
    root.append(view.element);
    input.register({ resolve: view.foregroundAction, root });
    view.element.focus();
    expect(key(value)).toBe(true);
    expect(activate).toHaveBeenCalledOnce();
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    expect(key(value, {}, "keyup")).toBe(true);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
    expect(activate).toHaveBeenCalledOnce();
  },
);

it.each(["e", "Enter", " "])(
  "keeps the cue of %s for the cue time when its action opens a modal",
  (value) => {
    vi.useFakeTimers();
    const { input, root } = fixture();
    const modal = document.createElement("aside");
    const inside = document.createElement("button");
    modal.append(inside);
    document.body.append(modal);
    let closeModal = () => undefined as void;
    const open = vi.fn(() => {
      closeModal = input.register({ layer: "modal", root: modal });
      inside.focus();
    });
    const view = createButton(document, {
      content: { kind: "text", label: "Pause" },
      getAction: () => ({ activate: open }),
      pressFeedback: "owned",
      rule: { holdMs: 500, slopPx: 8 },
    });
    cleanups.push(view.dispose, () => closeModal());
    root.append(view.element);
    input.register({ resolve: view.foregroundAction, root });
    view.element.focus();
    key(value);
    // happy-dom doesn't perform the browser's native key default.
    if (value === "Enter") {
      view.element.click();
    }
    if (value === " ") {
      key(value, {}, "keyup");
      view.element.click();
    }
    expect(open).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(inside);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  },
);

it("ends a settling cue at once on window blur, a hidden page and router disposal", () => {
  vi.useFakeTimers();
  const { input, root } = fixture();
  const view = createButton(document, {
    content: { kind: "text", label: "Use" },
    getAction: () => ({ activate: vi.fn() }),
    pressFeedback: "owned",
    rule: { holdMs: 500, slopPx: 8 },
  });
  cleanups.push(view.dispose);
  root.append(view.element);
  input.register({ resolve: view.foregroundAction, root });
  const hide = () => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "hidden");
  };
  for (const cancel of [
    () => window.dispatchEvent(new Event("blur")),
    hide,
    () => input.dispose(),
  ]) {
    view.element.focus();
    expect(key("e")).toBe(true);
    expect(key("e", {}, "keyup")).toBe(true);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    cancel();
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  }
  expect(vi.getTimerCount()).toBe(0);
});

it("admits a semantic action that declines paint but rejects a replacement during begin", () => {
  const { input, root } = fixture();
  const action = control(root);
  const end = vi.fn();
  let identity = 0;
  let replace = false;
  input.register({
    resolve: () => ({
      ...action,
      beginPressFeedback: () => {
        if (replace) {
          identity++;
          return end;
        }
        return undefined;
      },
      identity,
    }),
    root,
  });
  action.element.focus();
  expect(key(" ")).toBe(true);
  expect(action.activate).toHaveBeenCalledOnce();
  expect(key(" ", {}, "keyup")).toBe(true);
  replace = true;
  expect(key(" ")).toBe(true);
  expect(end).toHaveBeenCalledOnce();
  expect(key(" ", {}, "keyup")).toBe(true);
  expect(end).toHaveBeenCalledOnce();
  expect(action.activate).toHaveBeenCalledOnce();
});

const physicalAliases: ForegroundInputOptions = {
  classifySemanticKey: ({ code }) => (code === "KeyE" || code === "KeyF" ? "press" : undefined),
};

it("classifies shifted physical aliases immediately without sharing native confirmation", () => {
  vi.useFakeTimers();
  const { input, root } = fixture(physicalAliases);
  const activate = vi.fn();
  const view = createButton(document, {
    content: { kind: "text", label: "Use" },
    getAction: () => ({ activate }),
    pressFeedback: "owned",
    rule: { holdMs: 500, slopPx: 8 },
  });
  const other = control(root);
  const click = vi.fn();
  cleanups.push(view.dispose);
  root.append(view.element);
  view.element.addEventListener("click", click);
  input.register({ resolveKey: view.foregroundAction, root });
  view.element.focus();
  for (const [code, value] of [
    ["KeyE", "É"],
    ["KeyF", "А"],
    ["KeyF", "A"],
  ]) {
    expect(key(value!, { code: code!, shiftKey: true })).toBe(true);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    // A changed printed key during a repeat keeps the same physical owner.
    expect(key("a", { code: code!, repeat: true })).toBe(true);
    expect(document.activeElement).toBe(view.element);
    expect(key(value!, { code: code! }, "keyup")).toBe(true);
    vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
  }
  expect(key("e", { code: "KeyQ" })).toBe(false);
  expect(activate).toHaveBeenCalledTimes(3);
  expect(click).not.toHaveBeenCalled();
  expect(document.activeElement).not.toBe(other.element);
});

it("keeps physical aliases out of editing, composition, shortcuts and blocked admission", () => {
  const { input, root } = fixture(physicalAliases);
  const row = control(root);
  const editor = document.createElement("input");
  const slider = document.createElement("div");
  slider.setAttribute("role", "slider");
  slider.tabIndex = 0;
  root.append(editor, slider);
  const gate = createModalInputGate();
  input.register({
    guard: { gate },
    preserveKey: (event) => event.target === slider,
    resolveKey: () => row,
    root,
  });
  row.element.focus();
  for (const extra of [
    { altKey: true },
    { ctrlKey: true },
    { isComposing: true },
    { keyCode: 229 },
    { metaKey: true },
  ]) {
    expect(key("é", { code: "KeyE", ...extra })).toBe(false);
  }
  editor.focus();
  expect(key("é", { code: "KeyE" })).toBe(false);
  slider.focus();
  expect(key("é", { code: "KeyE" })).toBe(false);
  expect(key("ArrowRight", { code: "ArrowRight" })).toBe(false);
  row.element.focus();
  const modal = gate.open();
  expect(key("é", { code: "KeyE" })).toBe(true);
  modal.close();
  expect(key("é", { code: "KeyE", repeat: true })).toBe(true);
  expect(row.activate).not.toHaveBeenCalled();
});

it("leaves Up and Down to a focused scroller", () => {
  const { input, root } = fixture();
  const scroller = document.createElement("div");
  scroller.setAttribute("data-ui-scrolls", "");
  scroller.tabIndex = 0;
  root.append(scroller);
  const after = control(root);
  input.register({ resolve: () => after, root });
  scroller.focus();
  expect(key("ArrowDown")).toBe(false);
  expect(key("ArrowUp")).toBe(false);
  expect(document.activeElement).toBe(scroller);
  scroller.removeAttribute("data-ui-scrolls");
  expect(key("ArrowDown")).toBe(true);
  expect(document.activeElement).toBe(after.element);
});

it("uses the focused ready section without falling through to the pointer resolver", () => {
  const { input, root } = fixture(physicalAliases);
  const first = document.createElement("section");
  const second = document.createElement("section");
  root.append(first, second);
  const left = control(first);
  const right = control(second);
  const pointerAction = { ...right, activate: vi.fn() };
  let leftReady = true;
  const resolveKey = vi.fn((target: EventTarget) =>
    target === left.element && leftReady ? left : target === right.element ? right : null,
  );
  input.register({
    preserveKey: (event) => event.key === "ArrowDown",
    resolve: () => pointerAction,
    resolveKey,
    root,
  });
  for (const row of [left, right]) {
    row.element.focus();
    expect(key("é", { code: "KeyE" })).toBe(true);
    expect(key("é", { code: "KeyE" }, "keyup")).toBe(true);
  }
  leftReady = false;
  left.element.focus();
  expect(key("é", { code: "KeyE" })).toBe(true);
  expect(key("ArrowDown")).toBe(false);
  expect(vi.mocked(left.activate)).toHaveBeenCalledOnce();
  expect(vi.mocked(right.activate)).toHaveBeenCalledOnce();
  expect(pointerAction.activate).not.toHaveBeenCalled();
  resolveKey.mockClear();
  pointer("pointerdown", right.element);
  expect(pointer("pointerup", right.element)).toBe(true);
  expect(pointerAction.activate).toHaveBeenCalledOnce();
  expect(resolveKey).not.toHaveBeenCalled();
});

it.each(["focus", "identity", "removal", "readiness", "modal"] as const)(
  "cancels a native Space release resolved through resolveKey after %s changes",
  (loss) => {
    const { input, root } = fixture(physicalAliases);
    let identity = 0;
    let ready = true;
    const activate = vi.fn();
    const view = createButton(document, {
      content: { kind: "text", label: "Use" },
      getAction: () => ({ activate, identity }),
      pressFeedback: "owned",
      rule: { holdMs: 500, slopPx: 8 },
    });
    cleanups.push(view.dispose);
    root.append(view.element);
    const other = control(root);
    input.register({
      ready: () => ready,
      resolveKey: (target) => (target === view.element ? view.foregroundAction() : undefined),
      root,
    });
    view.element.focus();
    expect(key(" ", { code: "Space" })).toBe(false);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);
    if (loss === "focus") {
      other.element.focus();
    } else if (loss === "identity") {
      identity++;
      input.refresh();
    } else if (loss === "removal") {
      view.element.remove();
      input.refresh();
      other.element.focus();
    } else if (loss === "readiness") {
      ready = false;
      input.refresh();
      ready = true;
    } else {
      const modal = document.createElement("aside");
      document.body.append(modal);
      input.register({ layer: "modal", root: modal })();
    }
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(false);
    expect(key(" ", { code: "Space" }, "keyup")).toBe(true);
    expect(activate).not.toHaveBeenCalled();
    expect(other.activate).not.toHaveBeenCalled();
  },
);

it("does not dispatch a physical alias if resolution briefly opens a higher surface", () => {
  const { input, root } = fixture(physicalAliases);
  const row = control(root);
  const modal = document.createElement("aside");
  document.body.append(modal);
  input.register({
    resolveKey: () => {
      input.register({ layer: "modal", root: modal })();
      return row;
    },
    root,
  });
  row.element.focus();
  expect(key("é", { code: "KeyE" })).toBe(true);
  expect(key("é", { code: "KeyE" }, "keyup")).toBe(true);
  expect(row.activate).not.toHaveBeenCalled();
});

it("reserves actual navigation, dismissal and native confirmation ahead of a permissive classifier", () => {
  const classifySemanticKey = vi.fn(() => "press" as const);
  const { input, root } = fixture({ classifySemanticKey });
  const first = { ...control(root), native: true as const };
  const second = { ...control(root), native: true as const };
  const dismiss = vi.fn();
  const targets = () => [first.element, second.element];
  input.register({
    dismiss: () => ({ ...first, activate: dismiss }),
    resolveKey: (target) => [first, second].find(({ element }) => element === target),
    root,
    tabTargets: targets,
    targets,
  });

  first.element.focus();
  for (const [value, code, shiftKey, focused] of [
    ["Tab", "Tab", false, second.element],
    ["Tab", "Tab", true, first.element],
    ["ArrowDown", "ArrowDown", false, second.element],
    ["ArrowLeft", "ArrowLeft", false, first.element],
    ["ArrowRight", "ArrowRight", false, second.element],
    ["ArrowUp", "ArrowUp", false, first.element],
  ] as const) {
    expect(key(value, { code, shiftKey })).toBe(true);
    expect(document.activeElement).toBe(focused);
    key(value, { code, shiftKey }, "keyup");
  }

  expect(key("Escape", { code: "Escape" })).toBe(true);
  expect(dismiss).toHaveBeenCalledOnce();
  for (const [value, code] of [
    ["Enter", "NumpadEnter"],
    [" ", "Space"],
  ] as const) {
    expect(key(value, { code })).toBe(false);
    expect(key(value, { code }, "keyup")).toBe(false);
  }
  expect(classifySemanticKey).not.toHaveBeenCalled();
  expect(first.activate).not.toHaveBeenCalled();
  expect(second.activate).not.toHaveBeenCalled();
});

it("moves the focus again on each repeat of a held focus-move key, by a fresh press's route", () => {
  const { input, root } = fixture();
  const act = vi.fn();
  const [first, second, third] = [control(root, act), control(root), control(root)];
  const slider = document.createElement("div");
  slider.tabIndex = 0;
  slider.setAttribute("role", "slider");
  root.append(slider);
  input.register({ resolveKey: (target) => (target === first.element ? first : null), root });
  const hold = (value: string, code: string, repeats: number) => {
    const moved = [key(value, { code })];
    const focused = [document.activeElement];
    for (let count = 0; count < repeats; count++) {
      moved.push(key(value, { code, repeat: true }));
      focused.push(document.activeElement);
    }
    key(value, { code }, "keyup");
    return { focused, moved };
  };

  first.element.focus();
  expect(hold("s", "KeyS", 4)).toEqual({
    focused: [second.element, third.element, slider, first.element, second.element],
    moved: [true, true, true, true, true],
  });
  expect(hold("k", "KeyK", 2).focused).toEqual([first.element, slider, third.element]);
  // A slider keeps its horizontal keys, so the repeats that reach it adjust it instead.
  expect(hold("ArrowRight", "ArrowRight", 2)).toEqual({
    focused: [slider, slider, slider],
    moved: [true, false, false],
  });
  // A repeat with no fresh press here, such as a key held while the page opened, moves too.
  expect(key("ArrowDown", { code: "ArrowDown", repeat: true })).toBe(true);
  expect(document.activeElement).toBe(first.element);

  for (const [value, code] of [
    ["e", "KeyE"],
    ["Enter", "Enter"],
  ] as const) {
    expect(hold(value, code, 3)).toEqual({
      focused: Array.from({ length: 4 }, () => first.element),
      moved: [true, true, true, true],
    });
  }
  expect(act).toHaveBeenCalledTimes(2);
});

it("repeats a held Tab or Shift+Tab through a modal's Tab order, wrapping", () => {
  const { input, root } = fixture();
  const dialog = document.createElement("article");
  root.append(dialog);
  const buttons = [control(dialog), control(dialog), control(dialog)].map(({ element }) => element);
  const layer = createModalLayer(root, input);
  cleanups.push(layer.dispose);
  layer.open({ close: vi.fn(), focus: buttons[0]! }, dialog);
  const hold = (shiftKey: boolean) => {
    const focused = [];
    for (const repeat of [false, true, true, true]) {
      expect(key("Tab", { code: "Tab", repeat, shiftKey })).toBe(true);
      focused.push(document.activeElement);
    }
    key("Tab", { code: "Tab", shiftKey }, "keyup");
    return focused;
  };
  const [a, b, c] = buttons;
  expect(hold(false)).toEqual([b, c, a, b]);
  expect(hold(true)).toEqual([a, c, b, a]);
});

it.each(["microtask", "microtask without window.queueMicrotask", "keyup"])(
  "never calls a surface during its registration while Enter is held, then joins at the %s",
  async (join) => {
    if (join === "microtask without window.queueMicrotask") {
      // A game test window that lacks the member.
      const view = document.defaultView!;
      const own = Object.getOwnPropertyDescriptor(view, "queueMicrotask");
      Object.defineProperty(view, "queueMicrotask", { configurable: true, value: undefined });
      cleanups.push(() => {
        if (own === undefined) {
          Reflect.deleteProperty(view, "queueMicrotask");
        } else {
          Object.defineProperty(view, "queueMicrotask", own);
        }
      });
    }
    const { input, root } = fixture();
    const view = createButton(document, {
      content: { kind: "text", label: "Help" },
      getAction: () => ({ activate: vi.fn() }),
      pressFeedback: "owned",
      rule: { holdMs: 500, slopPx: 8 },
    });
    cleanups.push(view.dispose);
    root.append(view.element);
    input.register({ resolve: view.foregroundAction, root });
    view.element.focus();
    expect(key("Enter")).toBe(false);
    expect(view.element.hasAttribute("data-ui-pressed")).toBe(true);

    // A page whose callbacks read state it declares after registering, as in a closure's TDZ.
    const page = document.createElement("section");
    document.body.append(page);
    let declared = false;
    const paint = () => {
      if (!declared) {
        throw new ReferenceError("Cannot access 'paint' before initialization");
      }
      return true;
    };
    const none = () => {
      paint();
      return null;
    };
    const stop = input.register({
      active: paint,
      dismiss: none,
      guard: { gate: { accepts: paint, capture: () => paint } },
      preserveKey: () => !paint(),
      ready: paint,
      resolve: none,
      resolveKey: none,
      root: page,
      skip: none,
      tabTargets: () => {
        paint();
        return [];
      },
      targets: () => {
        paint();
        return [];
      },
    });
    cleanups.push(stop);
    // An action root's subscription refreshes the router at once, still before the declaration.
    input.refresh();
    declared = true;
    if (join !== "keyup") {
      await Promise.resolve();
    }
    // The page covers the held Enter, which loses its action and keeps its owner to its release.
    const heard = vi.fn();
    document.addEventListener("keyup", heard);
    cleanups.push(() => document.removeEventListener("keyup", heard));
    expect(key("Enter", {}, "keyup")).toBe(true);
    expect(heard).not.toHaveBeenCalled();
  },
);

it("refuses a surface registered twice, from another document or after disposal", () => {
  const { input, root } = fixture();
  const surface = { root };
  const stop = input.register(surface);
  expect(() => input.register(surface)).toThrow("already registered");
  stop();
  input.register(surface)();
  const foreign = document.implementation.createHTMLDocument().body;
  expect(() => input.register({ root: foreign })).toThrow("another document");
  input.dispose();
  expect(() => input.register(surface)).toThrow("disposed router");
});
