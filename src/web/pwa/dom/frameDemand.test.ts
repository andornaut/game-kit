import { describe, expect, it, vi } from "vitest";

import {
  createFrameDemand,
  type LoopState,
  SETTLE_FRAMES,
  WAKE_WINDOW_EVENTS,
  wakeOn,
} from "./frameDemand.ts";

class PageDocument extends EventTarget {
  visibilityState: DocumentVisibilityState = "visible";
  show(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

class PageWindow extends EventTarget {
  readonly frames = new Map<number, FrameRequestCallback>();
  private next = 0;
  requestAnimationFrame(callback: FrameRequestCallback): number {
    this.frames.set(++this.next, callback);
    return this.next;
  }
  cancelAnimationFrame(handle: number): void {
    this.frames.delete(handle);
  }
  // Runs the animation frames requested so far.
  animate(): void {
    const due = [...this.frames.values()];
    this.frames.clear();
    due.forEach((callback) => callback(0));
  }
}

function fixture() {
  const document = new PageDocument();
  const window = new PageWindow();
  const loop = {
    running: true,
    sleep: vi.fn(() => {
      loop.running = false;
    }),
    started: true,
    wake: vi.fn(() => {
      loop.running = true;
    }),
  };
  const onState = vi.fn<(state: LoopState) => void>();
  const demand = createFrameDemand({ document, window }, onState, loop);
  const settle = () => {
    for (let index = 0; index < SETTLE_FRAMES; index++) {
      demand.frame(true);
    }
  };
  return { demand, document, loop, onState, settle, window };
}

describe("createFrameDemand", () => {
  it("sleeps after the settle frames of a still screen and reports the loop idle", () => {
    const f = fixture();
    for (let index = 1; index < SETTLE_FRAMES; index++) {
      expect(f.demand.frame(true)).toBe(false);
    }
    expect(f.loop.sleep).not.toHaveBeenCalled();
    expect(f.demand.frame(true)).toBe(true);
    expect(f.loop.sleep).toHaveBeenCalledOnce();
    expect(f.onState.mock.calls).toEqual([["idle"]]);
  });

  it("restarts the settle after a busy frame or a request while the loop runs", () => {
    const f = fixture();
    for (let index = 0; index < SETTLE_FRAMES * 3; index++) {
      f.demand.frame(index % SETTLE_FRAMES !== 0);
    }
    f.demand.request();
    f.demand.frame(true);
    expect(f.loop.sleep).not.toHaveBeenCalled();
    expect(f.onState).not.toHaveBeenCalled();
    expect(f.window.frames.size).toBe(0);
  });

  it("wakes once at the next animation frame and reports the loop running", () => {
    const f = fixture();
    f.settle();
    f.demand.request();
    f.demand.request();
    expect(f.loop.wake).not.toHaveBeenCalled();
    expect(f.window.frames.size).toBe(1);
    f.window.animate();
    expect(f.loop.wake).toHaveBeenCalledOnce();
    f.demand.frame(true);
    expect(f.onState.mock.calls).toEqual([["idle"], ["running"]]);
  });

  it("stays asleep while the page is hidden and wakes as it shows", () => {
    const f = fixture();
    f.settle();
    f.demand.request();
    f.document.show("hidden");
    f.window.animate();
    f.demand.request();
    expect(f.window.frames.size).toBe(0);
    expect(f.loop.wake).not.toHaveBeenCalled();
    expect(f.onState.mock.calls).toEqual([["idle"]]);
    f.document.show("visible");
    f.window.animate();
    expect(f.loop.wake).toHaveBeenCalledOnce();
  });

  it("reports a page hidden while the loop runs until a frame after it shows", () => {
    const f = fixture();
    f.document.show("hidden");
    f.demand.frame(false);
    f.document.show("visible");
    f.demand.frame(false);
    expect(f.onState.mock.calls).toEqual([["hidden"], ["running"]]);
  });

  it("never wakes a loop that is stopped or once disposed", () => {
    const f = fixture();
    f.settle();
    f.loop.started = false;
    f.demand.request();
    expect(f.window.frames.size).toBe(0);
    f.loop.started = true;
    f.demand.request();
    f.demand.dispose();
    expect(f.window.frames.size).toBe(0);
    f.demand.request();
    f.document.show("hidden");
    f.document.show("visible");
    expect(f.window.frames.size).toBe(0);
    expect(f.demand.frame(true)).toBe(false);
  });
});

describe("wakeOn", () => {
  it("asks for a frame on each window and emitter event until stopped", () => {
    const window = new EventTarget();
    const viewport = new EventTarget();
    const listeners = new Map<string, () => void>();
    const emitter = {
      off: (event: string, listener: () => void) =>
        listeners.get(event) === listener && listeners.delete(event),
      on: (event: string, listener: () => void) => listeners.set(event, listener),
    };
    const demand = { request: vi.fn() };
    const stop = wakeOn(
      {
        emitters: [[emitter, ["start", "complete"]]],
        targets: [
          [window, WAKE_WINDOW_EVENTS],
          [viewport, ["resize"]],
          [undefined, ["loadingdone"]],
        ],
      },
      demand,
    );
    const emitAll = () => {
      WAKE_WINDOW_EVENTS.forEach((type) => window.dispatchEvent(new Event(type)));
      viewport.dispatchEvent(new Event("resize"));
      [...listeners.values()].forEach((listener) => listener());
    };
    emitAll();
    expect(demand.request).toHaveBeenCalledTimes(WAKE_WINDOW_EVENTS.length + 3);
    stop();
    emitAll();
    expect(demand.request).toHaveBeenCalledTimes(WAKE_WINDOW_EVENTS.length + 3);
    expect(listeners.size).toBe(0);
  });
});
