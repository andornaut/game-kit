// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { HoldActionBinding } from "../../input/dom/index.ts";
import { bindHoldAction, createActionRoot } from "../../ui/dom/controls/actionRoot.ts";
import { bindForegroundInput, KEY_PRESS_CUE_MS } from "../../ui/dom/foregroundInput.ts";
import { type CrashPage, type CrashScreenOptions, installCrashScreen } from "./crashScreen.ts";

const OPTIONS = {
  buildLabel: "v1.0.0",
  colours: {
    background: "#ffffff",
    buttonFace: "#dddddd",
    buttonLip: "#aaaaaa",
    ink: "#000000",
    text: "#222222",
  },
  dev: true,
  reloadPlacement: "actions",
  words: { body: "Saved progress is kept.", reload: "Reload", title: "Unable to continue" },
} as const;

const cleanups: (() => void)[] = [];

function crash(options: Partial<CrashScreenOptions> = {}) {
  const target = new EventTarget();
  const page = Object.assign(target, {
    document,
    getSelection: () => null,
    location: { reload: vi.fn() },
  }) as unknown as CrashPage;
  installCrashScreen({ ...OPTIONS, ...options }, page);
  const error = new Error("boom");
  target.dispatchEvent(Object.assign(new Event("error"), { error, filename: "/game.js" }));
  const buttons = [...document.querySelectorAll<HTMLButtonElement>(".crash-button")];
  return {
    copy: buttons.find((button) => button.textContent === "Copy")!,
    reload: buttons.find((button) => button.textContent === "Reload")!,
    screen: document.querySelector<HTMLElement>(".crash")!,
  };
}

function pointer(
  type: string,
  target: Element,
  init: { clientX?: number; pointerType?: string; relatedTarget?: Element } = {},
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      clientX: init.clientX ?? 1,
      clientY: 1,
      isPrimary: true,
      pointerId: 1,
      pointerType: init.pointerType ?? "mouse",
      relatedTarget: init.relatedTarget ?? null,
    }),
  );
}

function key(value: string, type: "keydown" | "keyup", target: Element): void {
  target.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: value }));
}

const pressed = (element: Element) => element.hasAttribute("data-ui-pressed");

afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup();
  }
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("crash screen press paint", () => {
  it.each(["mouse", "pen", "touch"])("marks a %s press until it ends or is cancelled", (type) => {
    const { copy, reload } = crash();
    pointer("pointerdown", reload, { pointerType: type });
    expect(pressed(reload)).toBe(true);
    expect(pressed(copy)).toBe(false);
    pointer("pointerup", reload, { pointerType: type });
    expect(pressed(reload)).toBe(false);
    pointer("pointerdown", copy, { pointerType: type });
    expect(pressed(copy)).toBe(true);
    pointer("pointercancel", copy, { pointerType: type });
    expect(pressed(copy)).toBe(false);
  });

  it("clears the mark when the press leaves the button or moves past the slop", () => {
    const { reload, screen } = crash();
    pointer("pointerdown", reload);
    pointer("pointerout", reload, { relatedTarget: screen });
    expect(pressed(reload)).toBe(false);
    pointer("pointerup", screen);
    pointer("pointerdown", reload);
    pointer("pointermove", screen);
    expect(pressed(reload)).toBe(false);
    pointer("pointerup", screen);
    pointer("pointerdown", reload, { pointerType: "touch" });
    pointer("pointermove", reload, { clientX: 40, pointerType: "touch" });
    expect(pressed(reload)).toBe(false);
    pointer("pointerup", reload, { pointerType: "touch" });
    expect(pressed(reload)).toBe(false);
  });

  it.each(["Enter", " "])(
    "marks %s on a focused button through foregroundInput until the cue ends",
    (value) => {
      vi.useFakeTimers();
      const input = bindForegroundInput({}, document);
      cleanups.push(input.dispose);
      const { copy, reload } = crash({ foregroundInput: input });
      reload.focus();
      key(value, "keydown", reload);
      expect(pressed(reload)).toBe(true);
      expect(pressed(copy)).toBe(false);
      key(value, "keyup", reload);
      vi.advanceTimersByTime(KEY_PRESS_CUE_MS);
      expect(pressed(reload)).toBe(false);
    },
  );

  // Pointer presses paint through any binding that passes the action on, such as a game root's.
  it("paints through a game's action root binding", () => {
    let api: ReturnType<typeof createActionRoot> | undefined;
    const bind: HoldActionBinding = (action) => {
      api ??= createActionRoot(
        {
          current: () => true,
          guard: { gate: { accepts: () => true, capture: () => () => true } },
          holdMs: 500,
          slopPx: () => 10,
        },
        action.element.closest<HTMLElement>(".crash")!,
      );
      return api.bindHoldAction(action);
    };
    cleanups.push(() => api?.dispose());
    const { reload } = crash({ bindHoldAction: bind });
    pointer("pointerdown", reload, { pointerType: "touch" });
    expect(pressed(reload)).toBe(true);
    pointer("pointerup", reload, { pointerType: "touch" });
    expect(pressed(reload)).toBe(false);
  });

  it("marks nothing for keys without foregroundInput, clicks, other buttons or a binding that drops the paint", () => {
    const { reload } = crash();
    for (const value of ["Enter", " "]) {
      reload.focus();
      key(value, "keydown", reload);
      expect(pressed(reload)).toBe(false);
      key(value, "keyup", reload);
    }
    reload.click();
    reload.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 2, isPrimary: true }),
    );
    expect(pressed(reload)).toBe(false);
    reload.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, button: 2 }));
    document.body.replaceChildren();
    const dropped = crash({
      bindHoldAction: (action) =>
        bindHoldAction({
          activate: action.activate,
          available: action.available,
          element: action.element,
        }),
    });
    pointer("pointerdown", dropped.reload);
    expect(pressed(dropped.reload)).toBe(false);
    pointer("pointerup", dropped.reload);
  });
});

describe("crash screen details text", () => {
  it("takes a tab stop once opened taller than its box, and none while it fits", () => {
    const { screen } = crash({ reloadPlacement: "panel" });
    const details = screen.querySelector<HTMLDetailsElement>(".crash-details")!;
    const stack = screen.querySelector<HTMLElement>(".crash-stack")!;
    // Closed, the text has no box.
    expect(stack.hasAttribute("tabindex")).toBe(false);
    Object.defineProperty(stack, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(stack, "scrollHeight", { configurable: true, value: 600 });
    details.open = true;
    details.dispatchEvent(new Event("toggle"));
    expect(stack.tabIndex).toBe(0);
    Object.defineProperty(stack, "scrollHeight", { configurable: true, value: 150 });
    window.dispatchEvent(new Event("resize"));
    expect(stack.hasAttribute("tabindex")).toBe(false);
  });
});
