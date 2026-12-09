// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { type CrashPage, installCrashScreen } from "./crashScreen.ts";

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
  words: { body: "Saved progress is kept.", reload: "Reload", title: "Unable to continue" },
} as const;

function crash(): { copy: HTMLButtonElement; reload: HTMLButtonElement; screen: HTMLElement } {
  const target = new EventTarget();
  const page = Object.assign(target, {
    document,
    getSelection: () => null,
    location: { reload: vi.fn() },
    navigator: {},
  }) as unknown as CrashPage;
  installCrashScreen(OPTIONS, page);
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
  init: { isPrimary?: boolean; pointerId?: number; pointerType?: string } = {},
): void {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: 1,
      clientY: 1,
      isPrimary: init.isPrimary ?? true,
      pointerId: init.pointerId ?? 1,
      pointerType: init.pointerType ?? "touch",
    }),
  );
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("crash screen touch press feedback", () => {
  it("marks a touched button pressed until the touch lifts or cancels", () => {
    const { copy, reload } = crash();
    pointer("pointerdown", reload);
    expect(reload.hasAttribute("data-ui-pressed")).toBe(true);
    // A second touch does not take over the press.
    pointer("pointerdown", copy, { isPrimary: false, pointerId: 2 });
    expect(copy.hasAttribute("data-ui-pressed")).toBe(false);
    pointer("pointerup", reload, { pointerId: 2 });
    expect(reload.hasAttribute("data-ui-pressed")).toBe(true);
    pointer("pointerup", reload);
    expect(reload.hasAttribute("data-ui-pressed")).toBe(false);
    pointer("pointerdown", copy);
    expect(copy.hasAttribute("data-ui-pressed")).toBe(true);
    pointer("pointercancel", copy);
    expect(copy.hasAttribute("data-ui-pressed")).toBe(false);
  });

  it("clears the mark when the touch moves off the button", () => {
    const { reload, screen } = crash();
    const under = vi.spyOn(document, "elementFromPoint").mockReturnValue(reload);
    pointer("pointerdown", reload);
    pointer("pointermove", reload);
    expect(reload.hasAttribute("data-ui-pressed")).toBe(true);
    under.mockReturnValue(screen);
    pointer("pointermove", reload);
    expect(reload.hasAttribute("data-ui-pressed")).toBe(false);
  });

  it("leaves mouse and pen presses to the native :active state", () => {
    const { reload } = crash();
    pointer("pointerdown", reload, { pointerType: "mouse" });
    pointer("pointerdown", reload, { pointerType: "pen" });
    expect(reload.hasAttribute("data-ui-pressed")).toBe(false);
  });
});

describe("crash screen details text", () => {
  it("takes a tab stop once opened taller than its box, and none while it fits", () => {
    const { screen } = crash();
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
