import { type VisibilitySource, watchVisibility } from "./visibility.ts";

// Frame demand: the game loop sleeps on a still screen and wakes when a frame is needed. The game
// reports each frame whether it was idle: nothing on show moves and no clock runs. Which screens
// are idle is the game's rule. After SETTLE_FRAMES idle frames in a row the loop sleeps once the
// current frame is drawn. A wake source (input, resize, a model change, a load or a new texture)
// asks for a frame, and the loop wakes at the next animation frame, once the event's own handlers
// have run. Phaser's wake steps at once, so it never runs inside a frame. A hidden page wakes
// nothing, and showing it asks for a frame.

// The parts of Phaser's TimeStep (game.loop) that frame demand drives.
export interface FrameLoop {
  readonly running: boolean;
  // False before the game boots and once it is destroyed, when wake would throw.
  readonly started: boolean;
  sleep(): void;
  wake(): void;
}

// The page's window: its events and animation frames.
export interface FrameWindow extends EventTarget {
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(handle: number): void;
}

// The loop's state, for the FPS readout's setLoopState: idle once frame demand sleeps it, or
// hidden while the page is hidden and the loop was not already idle.
export type LoopState = "hidden" | "idle" | "running";

export interface FrameDemand {
  // Something changed that a frame must show: wake the loop at the next animation frame.
  request(): void;
  // Reports a frame, from the scene's update. Returns whether the loop sleeps after it.
  frame(idle: boolean): boolean;
  // Drops a pending wake and stops following the page. It does not wake a sleeping loop.
  dispose(): void;
}

// Idle frames in a row before the loop sleeps, so a change's follow-up frames still run.
export const SETTLE_FRAMES = 10;

// onState is called on each change of the loop's state, which starts as running.
export function createFrameDemand(
  page: { readonly document: VisibilitySource; readonly window: FrameWindow },
  onState: (state: LoopState) => void,
  loop: FrameLoop,
): FrameDemand {
  let idleFrames = 0;
  let state: LoopState = "running";
  let disposed = false;
  let wakeFrame: number | undefined;
  const hidden = () => page.document.visibilityState === "hidden";
  const asleep = () => !disposed && loop.started && !loop.running && !hidden();
  const report = (next: LoopState) => {
    if (state !== next) {
      state = next;
      onState(next);
    }
  };
  const request = () => {
    idleFrames = 0;
    if (wakeFrame !== undefined || !asleep()) {
      return;
    }
    wakeFrame = page.window.requestAnimationFrame(() => {
      wakeFrame = undefined;
      if (asleep()) {
        loop.wake();
      }
    });
  };
  const stopVisibility = watchVisibility(page.window, page.document, (visible) => {
    if (visible) {
      request();
    } else if (state !== "idle") {
      report("hidden");
    }
  });
  return {
    dispose() {
      disposed = true;
      stopVisibility();
      if (wakeFrame !== undefined) {
        page.window.cancelAnimationFrame(wakeFrame);
        wakeFrame = undefined;
      }
    },
    frame(idle) {
      if (disposed) {
        return false;
      }
      idleFrames = idle ? idleFrames + 1 : 0;
      if (idleFrames < SETTLE_FRAMES) {
        report(hidden() ? "hidden" : "running");
        return false;
      }
      idleFrames = 0;
      loop.sleep();
      report("idle");
      return true;
    },
    request,
  };
}

// Something that emits named events, as Phaser's emitters do.
export interface WakeEmitter {
  on(event: string, listener: () => void): unknown;
  off(event: string, listener: () => void): unknown;
}

export interface WakeSources {
  readonly emitters: readonly (readonly [WakeEmitter, readonly string[]])[];
  // Heard in the capture phase. A target the browser lacks is passed as null or undefined.
  readonly targets: readonly (readonly [EventTarget | null | undefined, readonly string[]])[];
}

// The page window's events that ask for a frame.
export const WAKE_WINDOW_EVENTS = [
  "change",
  "click",
  "focusin",
  "input",
  "keydown",
  "keyup",
  "orientationchange",
  "pointercancel",
  "pointerdown",
  "pointerup",
  "resize",
  "wheel",
] as const;

// Asks for a frame on each event from the sources until the returned function is called.
export function wakeOn(sources: WakeSources, demand: Pick<FrameDemand, "request">): () => void {
  const listener = () => demand.request();
  const options = { capture: true, passive: true };
  for (const [emitter, events] of sources.emitters) {
    events.forEach((event) => emitter.on(event, listener));
  }
  for (const [target, events] of sources.targets) {
    events.forEach((event) => target?.addEventListener(event, listener, options));
  }
  return () => {
    for (const [emitter, events] of sources.emitters) {
      events.forEach((event) => emitter.off(event, listener));
    }
    for (const [target, events] of sources.targets) {
      events.forEach((event) => target?.removeEventListener(event, listener, options));
    }
  };
}
