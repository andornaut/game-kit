import type { RefusalCue } from "../../../ui/refusal.ts";

export type { RefusalCue } from "../../../ui/refusal.ts";

// Plays the refusal cue (ui/refusal) on an HTML control. The cue sets attributes and custom
// properties only; ui.css draws it, in the --ui-refusal-colour the game sets, on the control and
// on each label inside it that carries data-ui-refusal-label. A control drawn on a canvas takes
// the same cue's pose from ui/refusal refusalPose.

export const REFUSAL_ATTRIBUTES = {
  label: "data-ui-refusal-label",
  red: "data-ui-refusal-red",
  shake: "data-ui-refusal-shake",
};
export const REFUSAL_SHAKE = "--ui-refusal-shake";
export const REFUSAL_SHAKE_MS = "--ui-refusal-shake-ms";

// The shake attribute's value on each stroke, in turn.
const STROKES = { alternate: ["left", "right"], yoyo: ["out", "back"] } as const;

const running = new WeakMap<Element, () => void>();

// Plays the cue on element, restarting it if one is already playing there. Returns a function
// that stops it at once; reducedMotion is read when the cue starts.
export function refuse(cue: RefusalCue, reducedMotion: boolean, element: HTMLElement): () => void {
  running.get(element)?.();
  const shakeMs = cue.shakeMs ?? cue.stepMs;
  const strokes = STROKES[cue.shakeShape ?? "alternate"];
  const timers: ReturnType<typeof setTimeout>[] = [];
  const stop = () => {
    timers.forEach(clearTimeout);
    element.removeAttribute(REFUSAL_ATTRIBUTES.red);
    element.removeAttribute(REFUSAL_ATTRIBUTES.shake);
    element.style.removeProperty(REFUSAL_SHAKE);
    element.style.removeProperty(REFUSAL_SHAKE_MS);
    if (running.get(element) === stop) {
      running.delete(element);
    }
  };
  const flash = (index: number) => {
    if (index < cue.steps) {
      element.toggleAttribute(REFUSAL_ATTRIBUTES.red, index % 2 === 0);
      timers.push(setTimeout(() => flash(index + 1), cue.stepMs));
    }
  };
  const stroke = (index: number) => {
    element.setAttribute(REFUSAL_ATTRIBUTES.shake, index % 2 === 0 ? strokes[0] : strokes[1]);
    timers.push(setTimeout(() => stroke(index + 1), shakeMs));
  };
  running.set(element, stop);
  timers.push(setTimeout(stop, cue.steps * cue.stepMs));
  if (reducedMotion) {
    element.setAttribute(REFUSAL_ATTRIBUTES.red, "");
  } else {
    element.style.setProperty(REFUSAL_SHAKE, String(cue.shake));
    element.style.setProperty(REFUSAL_SHAKE_MS, String(shakeMs));
    flash(0);
    stroke(0);
  }
  return stop;
}

// Whether a cue refuse started is playing on element.
export function refusing(element: HTMLElement): boolean {
  return running.has(element);
}

// Stops the cue playing on element at once, if any.
export function stopRefusal(element: HTMLElement): void {
  running.get(element)?.();
}
