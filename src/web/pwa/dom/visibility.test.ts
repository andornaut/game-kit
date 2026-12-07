import { describe, expect, it, vi } from "vitest";

import { type VisibilitySource, watchPageHideSignals, watchVisibility } from "./visibility.ts";

class FakeDocument extends EventTarget implements VisibilitySource {
  visibilityState: DocumentVisibilityState;

  constructor(visibilityState: DocumentVisibilityState) {
    super();
    this.visibilityState = visibilityState;
  }
}

// An event to dispatch: a window event by name, or a visibilitychange to a state.
type Step = "pagehide" | "pageshow" | DocumentVisibilityState;

describe("watchVisibility", () => {
  it.each<[string, DocumentVisibilityState, Step[], boolean[]]>([
    ["a page hidden and shown again", "visible", ["hidden", "visible"], [false, true]],
    ["a repeated state", "visible", ["visible", "hidden", "hidden"], [false]],
    ["pageshow after pagehide", "visible", ["pagehide", "pageshow"], [false, true]],
    ["pageshow on a still-hidden page", "hidden", ["pageshow"], []],
    ["a page starting hidden and shown", "hidden", ["visible"], [true]],
  ])("reports %s", (_, initial, steps, reported) => {
    const page = new EventTarget();
    const document = new FakeDocument(initial);
    const changes: boolean[] = [];
    watchVisibility(page, document, (visible) => changes.push(visible));
    for (const step of steps) {
      if (step === "pagehide" || step === "pageshow") {
        page.dispatchEvent(new Event(step));
      } else {
        document.visibilityState = step;
        document.dispatchEvent(new Event("visibilitychange"));
      }
    }
    expect(changes).toEqual(reported);
  });

  it.each<Step>(["hidden", "pagehide"])("reports nothing for %s after stopping", (step) => {
    const page = new EventTarget();
    const document = new FakeDocument("visible");
    const changes: boolean[] = [];
    watchVisibility(page, document, (visible) => changes.push(visible))();
    document.visibilityState = "hidden";
    (step === "pagehide" ? page : document).dispatchEvent(
      new Event(step === "pagehide" ? step : "visibilitychange"),
    );
    expect(changes).toEqual([]);
  });
});

describe("watchPageHideSignals", () => {
  it.each<[string, DocumentVisibilityState, [Step, number][]]>([
    [
      "hidden visibilitychange followed by pagehide",
      "visible",
      [
        ["hidden", 1],
        ["pagehide", 2],
        ["hidden", 3],
        ["pageshow", 3],
        ["visible", 3],
      ],
    ],
    [
      "pagehide while visible followed by hidden visibilitychange",
      "visible",
      [
        ["pagehide", 1],
        ["hidden", 2],
      ],
    ],
    [
      "repeated pagehide on a page starting hidden",
      "hidden",
      [
        ["pageshow", 0],
        ["pagehide", 1],
        ["pagehide", 2],
      ],
    ],
  ])("reports %s", (_, initial, steps) => {
    const page = new EventTarget();
    const document = new FakeDocument(initial);
    const onHide = vi.fn();
    watchPageHideSignals(page, document, onHide);
    expect(onHide).not.toHaveBeenCalled();
    for (const [step, calls] of steps) {
      if (step === "pagehide" || step === "pageshow") {
        page.dispatchEvent(new Event(step));
      } else {
        document.visibilityState = step;
        document.dispatchEvent(new Event("visibilitychange"));
      }
      expect(onHide).toHaveBeenCalledTimes(calls);
    }
  });

  it("removes both hide listeners on disposal", () => {
    const page = new EventTarget();
    const document = new FakeDocument("hidden");
    const onHide = vi.fn();
    watchPageHideSignals(page, document, onHide)();
    document.dispatchEvent(new Event("visibilitychange"));
    page.dispatchEvent(new Event("pagehide"));
    expect(onHide).not.toHaveBeenCalled();
  });
});
