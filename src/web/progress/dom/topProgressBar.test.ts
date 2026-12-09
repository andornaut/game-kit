// @vitest-environment happy-dom
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";

import { createLayeredProgress, createProgressState } from "../../../progressState.ts";
import type { ProgressBarColours } from "./progressBar.ts";
import { mountTopProgressBar, type TopProgressBarContext } from "./topProgressBar.ts";

const observers: FakeObserver[] = [];

class FakeObserver {
  readonly observed: Element[] = [];
  disconnected = false;
  readonly callback: () => void;
  constructor(callback: () => void) {
    this.callback = callback;
    observers.push(this);
  }
  observe(target: Element): void {
    this.observed.push(target);
  }
  disconnect(): void {
    this.disconnected = true;
  }
}

const original = Object.getOwnPropertyDescriptor(window, "ResizeObserver");
beforeAll(() => {
  Object.defineProperty(window, "ResizeObserver", { configurable: true, value: FakeObserver });
});
afterAll(() => {
  if (original === undefined) {
    Reflect.deleteProperty(window, "ResizeObserver");
  } else {
    Object.defineProperty(window, "ResizeObserver", original);
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  observers.length = 0;
  document.body.replaceChildren();
});

// A CSS value as this document's style declarations hold it.
function css(property: "backgroundColor" | "transform", value: string): string {
  const probe = document.createElement("div");
  probe.style[property] = value;
  return probe.style[property];
}

const CONTEXT: TopProgressBarContext = {
  frame: { height: 3, width: 200, x: 0, y: 0 },
  scale: "width",
  style: { border: 0, fills: [0x00ff00], frame: 0x000000, track: 0x333333 },
  timing: { cycleMs: 1000, fullMs: 300, segment: 0.25 },
};

function sized(width: number, height: number): HTMLElement {
  const parent = document.createElement("div");
  Object.defineProperty(parent, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(parent, "clientHeight", { configurable: true, value: height });
  document.body.append(parent);
  return parent;
}

it("stretches a fixed top host across its parent and follows its resizes", () => {
  const parent = sized(400, 300);
  const progress = createProgressState();
  const view = mountTopProgressBar({ ...CONTEXT, className: "loading" }, progress, parent);
  expect(view.element.parentElement).toBe(parent);
  expect(view.element.className).toBe("loading");
  expect(view.element.style.position).toBe("fixed");
  expect(view.element.style.left).toBe("0px");
  // Below the top safe-area inset, the frame's where the turned-frame stylesheet sets it.
  expect(view.element.style.top).toBe(
    "var(--ui-edge-offset-top, var(--inset-top, env(safe-area-inset-top, 0px)))",
  );
  expect(view.element.style.width).toBe("200px");
  expect(view.element.style.height).toBe("3px");
  expect(view.element.style.transform).toBe(css("transform", "scaleX(2)"));
  expect(view.bar.parentElement).toBe(view.element);
  Object.defineProperty(parent, "clientWidth", { configurable: true, value: 100 });
  observers[0]!.callback();
  expect(observers[0]!.observed).toEqual([parent]);
  expect(view.element.style.transform).toBe(css("transform", "scaleX(0.5)"));
  view.dispose();
  view.dispose();
  expect(observers[0]!.disconnected).toBe(true);
  expect(parent.childElementCount).toBe(0);
});

it("scales both axes inside a positioning parent, limited by its height", () => {
  const parent = sized(400, 150);
  const view = mountTopProgressBar(
    { ...CONTEXT, position: "absolute", scale: "both", viewHeight: 100 },
    createProgressState(),
    parent,
  );
  expect(view.element.style.position).toBe("absolute");
  expect(view.element.style.transform).toBe(css("transform", "scale(2, 1.5)"));
  const uniform = mountTopProgressBar({ ...CONTEXT, scale: "both" }, createProgressState(), parent);
  expect(uniform.element.style.transform).toBe(css("transform", "scale(2, 2)"));
  expect(() =>
    mountTopProgressBar({ ...CONTEXT, viewHeight: 0 }, createProgressState(), parent),
  ).toThrow(RangeError);
});

it("follows the progress source, named by the parent or the document, until disposed", () => {
  const parent = sized(200, 100);
  document.title = "Game";
  const progress = createProgressState();
  const view = mountTopProgressBar(CONTEXT, progress, parent);
  expect(view.bar.getAttribute("aria-label")).toBe("Game");
  expect(view.bar.hidden).toBe(true);
  parent.setAttribute("aria-label", "Archie");
  const handle = progress.begin();
  expect(view.bar.hidden).toBe(false);
  expect(view.bar.dataset.state).toBe("pending");
  expect(view.bar.getAttribute("aria-label")).toBe("Archie");
  view.dispose();
  handle.progress(0.5);
  expect(view.bar.dataset.state).toBe("pending");
  const named = mountTopProgressBar({ ...CONTEXT, label: "Loading" }, progress, parent);
  expect(named.bar.getAttribute("aria-label")).toBe("Loading");
});

it("repaints in dimmed colours while the dim applies, and takes new colours in place", () => {
  const parent = sized(200, 100);
  let modal = true;
  const dimmed = (colours: ProgressBarColours): ProgressBarColours => ({
    ...colours,
    fills: colours.fills.map(() => 0x111111),
    frame: 0x111111,
    track: 0x111111,
  });
  const active = vi.fn(() => modal);
  const progress = createProgressState();
  const view = mountTopProgressBar(
    { ...CONTEXT, dim: { active, colours: dimmed } },
    progress,
    parent,
  );
  const track = view.bar.firstElementChild as HTMLElement;
  expect(track.style.backgroundColor).toBe(css("backgroundColor", "#111111"));
  modal = false;
  progress.begin();
  expect(track.style.backgroundColor).toBe(css("backgroundColor", "#333333"));
  modal = true;
  view.repaint();
  expect(track.style.backgroundColor).toBe(css("backgroundColor", "#111111"));
  modal = false;
  view.repaint();
  view.setColours({ ...CONTEXT.style, track: 0x444444 });
  expect(track.style.backgroundColor).toBe(css("backgroundColor", "#444444"));
  expect(view.bar.dataset.state).toBe("pending");
});

// A boot whose determinate run finishes over a lower layer still pending, such as module
// startup, on a main thread busy enough that the stylesheet's hold and fade start late.
// tests/e2e/progress-bar-hold.ts checks the same in Chromium under progressBar.css.
it("holds a finished bar full through its fade, past the layers' hold", async () => {
  vi.useFakeTimers();
  let fadeEnds!: () => void;
  const finished = new Promise<void>((resolve) => {
    fadeEnds = resolve;
  });
  const fading = [{ animationName: "progress-bar-complete", finished } as unknown as Animation];
  function animations(this: Element) {
    return this.getAttribute("data-state") === "complete" ? fading : [];
  }
  const getAnimations = vi.spyOn(Element.prototype, "getAnimations").mockImplementation(animations);
  const timing = { cycleMs: 1000, fadeMs: 150, fullMs: 250, segment: 0.25 };
  const run = createProgressState();
  const startup = createProgressState();
  const startupLoad = startup.begin();
  const progress = createLayeredProgress(globalThis, timing, {
    background: startup,
    foreground: run,
  });
  const view = mountTopProgressBar({ ...CONTEXT, timing }, progress, sized(200, 100));
  const reads = run.begin();
  reads.progress(0.6);
  reads.progress(1);
  reads.finish();
  expect(view.bar.dataset.state).toBe("complete");
  // The layers release the pending startup once their own hold has passed.
  vi.advanceTimersByTime(400);
  expect(view.bar.dataset.state).toBe("complete");
  expect(view.bar.getAttribute("aria-valuenow")).toBe("1");
  startupLoad.finish();
  vi.advanceTimersByTime(400);
  expect(view.bar.dataset.state).toBe("complete");
  fadeEnds();
  await finished;
  expect(view.bar.dataset.state).toBe("idle");
  expect(view.bar.hidden).toBe(true);
  expect(getAnimations).toHaveBeenCalled();
  view.dispose();
  progress.dispose();
});
