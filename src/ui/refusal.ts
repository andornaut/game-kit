// The refusal cue for a control that cannot act, as data. For steps steps of stepMs each the
// control turns red on every even step, and for the same time it shakes shake base px, one stroke
// every shakeMs, in one of two shapes: alternate holds left and right in turn, and yoyo glides out
// to the right and back. A negative shake mirrors it. With reduced motion it holds red for the
// same time and does not move. web/ui/dom/refusalCue plays it on an HTML control and refusalPose
// gives its pose for a control drawn on a canvas.

export interface RefusalCue {
  readonly shake: number;
  // Alternate when undefined.
  readonly shakeShape?: "alternate" | "yoyo";
  // One stroke's time; stepMs when undefined.
  readonly shakeMs?: number;
  readonly stepMs: number;
  readonly steps: number;
}

// A refused control's pose: whether it shows the refusal colour, and how far right of its place
// it sits, in the cue's base px (negative is left), unrounded.
export interface RefusalPose {
  readonly shake: number;
  readonly tinted: boolean;
}

// The cue's pose elapsedMs after it starts, with the DOM cue's phase: red on steps 0, 2, ...,
// alternate strokes left then right, yoyo strokes out then back. Null before the start, from
// the end on and for a nonfinite elapsedMs, when the control rests. A repeat refusal restarts
// the cue, so the caller restarts elapsedMs.
export function refusalPose(
  cue: RefusalCue,
  reducedMotion: boolean,
  elapsedMs: number,
): RefusalPose | null {
  if (!(elapsedMs >= 0) || elapsedMs >= cue.steps * cue.stepMs) {
    return null;
  }
  if (reducedMotion) {
    return { shake: 0, tinted: true };
  }
  const tinted = Math.floor(elapsedMs / cue.stepMs) % 2 === 0;
  const shakeMs = cue.shakeMs ?? cue.stepMs;
  const outward = Math.floor(elapsedMs / shakeMs) % 2 === 0;
  if ((cue.shakeShape ?? "alternate") === "alternate") {
    return { shake: outward ? -cue.shake : cue.shake, tinted };
  }
  const along = (elapsedMs % shakeMs) / shakeMs;
  return { shake: cue.shake * (outward ? along : 1 - along), tinted };
}
