import { type VisibilitySource, watchVisibility } from "./visibility.ts";

// The parts of an AudioContext this uses; Phaser's WebAudioSoundManager.context is one.
export interface ResumableAudioContext {
  resume(): Promise<void>;
  readonly state: string;
}

// Events that count as a user gesture for starting audio. touchend rather than touchstart,
// because iOS Safari only unlocks audio on the end of a touch.
export const AUDIO_UNLOCK_EVENTS = ["keydown", "mousedown", "pointerup", "touchend"] as const;

// Mobile browsers start an AudioContext suspended until a user gesture. This resumes it on each
// gesture until it is running, then stops listening. Returns a function that stops listening.
export function unlockAudioOnFirstGesture(
  gestureTarget: EventTarget,
  audioContext: ResumableAudioContext,
): () => void {
  const stopListening = () => {
    for (const type of AUDIO_UNLOCK_EVENTS) {
      gestureTarget.removeEventListener(type, onGesture);
    }
  };
  function onGesture(): void {
    if (audioContext.state === "running") {
      stopListening();
      return;
    }
    audioContext
      .resume()
      .then(() => {
        if (audioContext.state === "running") {
          stopListening();
        }
      })
      .catch(() => {});
  }
  if (audioContext.state === "running") {
    return stopListening;
  }
  for (const type of AUDIO_UNLOCK_EVENTS) {
    gestureTarget.addEventListener(type, onGesture);
  }
  return stopListening;
}

// An AudioContext the keeper created, which it closes on disposal.
export interface ClosableAudioContext extends ResumableAudioContext {
  close(): Promise<void>;
}

// Where keepAudioRunning finds its context. existing: get() is read on each gesture and resume,
// and undefined (no context yet, or a sound manager without Web Audio) is skipped. lazy:
// create() runs inside a gesture, or the caller's open(), while there is no context; a create that
// throws leaves none, and the next gesture tries again.
export type AudioContextSource<Context extends ResumableAudioContext> =
  | { readonly get: () => Context | undefined; readonly kind: "existing" }
  | { readonly create: () => Context & ClosableAudioContext; readonly kind: "lazy" };

export interface KeepAudioRunningOptions<Context extends ResumableAudioContext> {
  // Whether the game may make sound now (unmuted, the sound switch on), asked on each gesture and
  // resume. Without it, always.
  readonly allowed?: () => boolean;
  // Called with the first error a resume rejects or throws with; later ones are ignored.
  readonly onResumeError?: (error: unknown) => void;
  readonly source: AudioContextSource<Context>;
  // The document, to resume on each return to the foreground (watchVisibility).
  readonly visibility?: VisibilitySource;
}

export interface AudioKeeper<Context extends ResumableAudioContext> {
  // The context now: existing's get(), or the one lazy created. Undefined after dispose.
  context(): Context | undefined;
  // Removes the listeners and closes a context the keeper created, ignoring a rejection.
  // Idempotent.
  dispose(): void;
  // Does what the keeper's own gesture listeners do: while allowed() holds, creates a lazy
  // source's missing context and resumes a stopped one. Call it inside the caller's gesture, such
  // as the click that turns sound on after those listeners ran.
  open(): void;
  // Resumes a stopped context now, for an unmute or volume change. Never creates one.
  resume(): void;
}

// States a resume can leave: iOS leaves a context interrupted after a call or Siri and suspended
// after switching apps. A closed context cannot resume.
const STOPPED_STATES: ReadonlySet<string> = new Set(["interrupted", "suspended"]);
const GESTURE_LISTENER = { capture: true, passive: true } as const;

// Keeps audio running for the page's life: a phone can stop a running context again, so every
// gesture (each AUDIO_UNLOCK_EVENTS type on gestureTarget, the page's window, in the capture
// phase) resumes a suspended or interrupted context while allowed() holds, and never stops
// listening after the first unlock. With visibility, each return to the foreground resumes too.
export function keepAudioRunning<Context extends ResumableAudioContext>(
  { allowed = () => true, onResumeError, source, visibility }: KeepAudioRunningOptions<Context>,
  gestureTarget: EventTarget,
): AudioKeeper<Context> {
  let created: (Context & ClosableAudioContext) | undefined;
  let disposed = false;
  let reported = false;

  const report = (error: unknown) => {
    if (!reported) {
      reported = true;
      onResumeError?.(error);
    }
  };
  const current = (): Context | undefined => (source.kind === "existing" ? source.get() : created);
  const resumeStopped = (context: Context | undefined) => {
    if (context === undefined || !STOPPED_STATES.has(context.state)) {
      return;
    }
    try {
      context.resume().catch(report);
    } catch (error) {
      report(error);
    }
  };
  const resume = () => {
    if (!disposed && allowed()) {
      resumeStopped(current());
    }
  };
  const open = () => {
    if (disposed || !allowed()) {
      return;
    }
    if (source.kind === "lazy" && created === undefined) {
      try {
        created = source.create();
      } catch {
        created = undefined;
      }
    }
    resumeStopped(current());
  };
  for (const type of AUDIO_UNLOCK_EVENTS) {
    gestureTarget.addEventListener(type, open, GESTURE_LISTENER);
  }
  const stopVisibility =
    visibility === undefined
      ? undefined
      : watchVisibility(gestureTarget, visibility, (visible) => {
          if (visible) {
            resume();
          }
        });
  return {
    context: () => (disposed ? undefined : current()),
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const type of AUDIO_UNLOCK_EVENTS) {
        gestureTarget.removeEventListener(type, open, GESTURE_LISTENER);
      }
      stopVisibility?.();
      const closing = created;
      created = undefined;
      try {
        closing?.close().catch(() => undefined);
      } catch {
        // A context that cannot close is left to the page's end.
      }
    },
    open,
    resume,
  };
}
