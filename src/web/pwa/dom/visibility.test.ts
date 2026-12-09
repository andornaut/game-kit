import { describe, expect, it, vi } from "vitest";

import {
  type VisibilitySource,
  watchPageHideSignals,
  watchPageTeardown,
  watchVisibility,
  watchVisibilitySignals,
} from "./visibility.ts";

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

describe("watchVisibilitySignals", () => {
  it("delivers each native visibilitychange during dispatch, including repeated states", () => {
    const document = new FakeDocument("visible");
    const seen: Event[] = [];
    const stop = watchVisibilitySignals({ visibilityTarget: document }, (event) => {
      seen.push(event);
    });
    expect(seen).toEqual([]);

    const states = ["visible", "hidden", "hidden", "visible", "visible"] as const;
    for (const [index, state] of states.entries()) {
      document.visibilityState = state;
      const event = new Event("visibilitychange");
      document.dispatchEvent(event);
      expect(seen).toHaveLength(index + 1);
      expect(seen[index]).toBe(event);
    }

    document.dispatchEvent(new Event("pagehide"));
    document.dispatchEvent(new Event("pageshow"));
    stop();
    document.dispatchEvent(new Event("visibilitychange"));
    expect(seen).toHaveLength(states.length);
  });

  it("forwards pagehide from the supplied target and disposes both listeners", () => {
    const visibilityTarget = new EventTarget();
    const pageHideTarget = new EventTarget();
    const onSignal = vi.fn<(event: Event) => void>();
    const stop = watchVisibilitySignals({ pageHideTarget, visibilityTarget }, onSignal);
    pageHideTarget.dispatchEvent(new Event("pageshow"));
    expect(onSignal).not.toHaveBeenCalled();

    const hide = new Event("pagehide");
    pageHideTarget.dispatchEvent(hide);
    expect(onSignal.mock.calls[0]?.[0]).toBe(hide);
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(onSignal).toHaveBeenCalledTimes(2);
    stop();
    pageHideTarget.dispatchEvent(new Event("pagehide"));
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(onSignal).toHaveBeenCalledTimes(2);
  });

  it("supports a missing page target and independently disposable subscriptions", () => {
    const visibilityTarget = new EventTarget();
    const onSignal = vi.fn();
    const stop = watchVisibilitySignals({ pageHideTarget: null, visibilityTarget }, onSignal);
    const stopOther = watchVisibilitySignals({ visibilityTarget }, onSignal);
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(onSignal).toHaveBeenCalledTimes(2);
    stop();
    visibilityTarget.dispatchEvent(new Event("visibilitychange"));
    expect(onSignal).toHaveBeenCalledTimes(3);
    stopOther();
  });
});

function pageTransition(type: "pagehide" | "pageshow", persisted: boolean): Event {
  return Object.assign(new Event(type), { persisted });
}

describe("watchPageTeardown", () => {
  it("fires once on the first non-persisted pagehide and then stops listening", () => {
    const page = new EventTarget();
    const onTeardown = vi.fn();
    watchPageTeardown(page, onTeardown);
    page.dispatchEvent(pageTransition("pagehide", true));
    page.dispatchEvent(pageTransition("pageshow", true));
    page.dispatchEvent(pageTransition("pageshow", false));
    expect(onTeardown).not.toHaveBeenCalled();
    page.dispatchEvent(pageTransition("pagehide", false));
    page.dispatchEvent(pageTransition("pagehide", false));
    expect(onTeardown).toHaveBeenCalledOnce();
  });

  it("treats a pagehide without persisted as a teardown", () => {
    const page = new EventTarget();
    const onTeardown = vi.fn();
    watchPageTeardown(page, onTeardown);
    page.dispatchEvent(new Event("pagehide"));
    expect(onTeardown).toHaveBeenCalledOnce();
  });

  it("stops idempotently, before the event and from inside the callback", () => {
    const page = new EventTarget();
    const removed = vi.spyOn(page, "removeEventListener");
    const stopped = vi.fn();
    watchPageTeardown(page, stopped)();
    page.dispatchEvent(pageTransition("pagehide", false));
    expect(stopped).not.toHaveBeenCalled();

    let stop: () => void = () => undefined;
    const inside = vi.fn(() => {
      stop();
      stop();
    });
    stop = watchPageTeardown(page, inside);
    page.dispatchEvent(pageTransition("pagehide", false));
    stop();
    expect(inside).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledTimes(2);
  });
});
