import { cssHex } from "../../../colour.ts";
import {
  checkProgressBarStyle,
  checkProgressMotion,
  indeterminateTravel,
  progressBarLayout,
  type ProgressBarStyle,
  type ProgressMotion,
  type ProgressValue,
} from "../../../progress.ts";
import type { ProgressSnapshot } from "../../../progressState.ts";
import type { Point, Rect } from "../../../rect.ts";

// The names progressBar.css reads. The bar is PROGRESS_BAR_CLASS with its data-state; each fill
// band is a PROGRESS_BAR_BAND_CLASS clip holding one coloured segment.
export const PROGRESS_BAR_CLASS = "progress-bar";
export const PROGRESS_BAR_BAND_CLASS = "progress-bar-band";
export const PROGRESS_BAR_PROPERTIES = {
  cycle: "--progress-bar-cycle",
  fade: "--progress-bar-fade",
  full: "--progress-bar-full",
  segment: "--progress-bar-segment",
  segmentWidth: "--progress-bar-segment-width",
  steps: "--progress-bar-steps",
} as const;

// pending: unknown total, the segment travels; determinate: a measured share; complete: full
// for the full hold, then fading out over the fade, then idle; idle: hidden.
export type ProgressBarState = "complete" | "determinate" | "idle" | "pending";

// progressBar.css's animation of a complete bar, which spans the full hold and the fade.
const COMPLETE_ANIMATION = "progress-bar-complete";
// The stylesheet's full hold without timing.
const DEFAULT_FULL_MS = 250;
const IDLE: ProgressSnapshot = { active: false, value: undefined };

// The indeterminate motion, how long a finished measured bar stays full and how long it then
// takes to fade out, default 0. With it the segment steps a whole pixel at a time; without it
// the stylesheet's defaults apply and the segment travels continuously.
export interface DomProgressTiming extends ProgressMotion {
  readonly fadeMs?: number;
  readonly fullMs: number;
}

// A style's colours alone, which paint changes on a mounted bar.
export type ProgressBarColours = Pick<
  ProgressBarStyle,
  "fills" | "frame" | "frameAlpha" | "track" | "trackAlpha"
>;

export interface DomProgressBarOptions {
  readonly style: ProgressBarStyle;
  readonly frame: Rect;
  readonly timing?: DomProgressTiming | undefined;
}

// Opaque colours stay #rrggbb; translucent ones are rgba().
const cssColour = (colour: number, alpha = 1) =>
  alpha === 1
    ? cssHex(colour)
    : `rgba(${(colour >> 16) & 0xff}, ${(colour >> 8) & 0xff}, ${colour & 0xff}, ${alpha})`;

// Throws as checkProgressBarStyle and checkProgressMotion do, and on a negative or nonfinite
// fullMs or fadeMs.
const checkOptions = (style: ProgressBarStyle, timing: DomProgressTiming | undefined) => {
  checkProgressBarStyle(style);
  if (timing === undefined) {
    return;
  }
  checkProgressMotion(timing);
  const fadeMs = timing.fadeMs ?? 0;
  if (!(Number.isFinite(timing.fullMs) && timing.fullMs >= 0)) {
    throw new RangeError(`Full hold must be nonnegative and finite: ${timing.fullMs}`);
  }
  if (!(Number.isFinite(fadeMs) && fadeMs >= 0)) {
    throw new RangeError(`Fade must be nonnegative and finite: ${fadeMs}`);
  }
};

const timingProperties = (timing: DomProgressTiming): Readonly<Record<string, string>> => ({
  [PROGRESS_BAR_PROPERTIES.cycle]: `${timing.cycleMs}ms`,
  [PROGRESS_BAR_PROPERTIES.fade]: `${timing.fadeMs ?? 0}ms`,
  [PROGRESS_BAR_PROPERTIES.full]: `${timing.fullMs}ms`,
  [PROGRESS_BAR_PROPERTIES.segment]: String(timing.segment),
});

// The custom properties that land a pending bar's travelling segment on whole pixels of its
// frame's units, as indeterminateSegment does: the segment's width in px and the number of
// one-pixel steps it takes each cycle. progressBar.css reads them together. Empty for a track
// narrower than one pixel. progressBarMarkup writes the same values for markup that a page holds
// before any script runs. Throws as checkProgressMotion does.
export function progressBarPixelProperties(
  style: ProgressBarStyle,
  motion: ProgressMotion,
  frame: Rect,
): Readonly<Record<string, string>> {
  const { length, steps } = indeterminateTravel(
    motion,
    progressBarLayout(style, frame, 1).track.width,
  );
  if (steps === 0) {
    return {};
  }
  return {
    [PROGRESS_BAR_PROPERTIES.segmentWidth]: `${length}px`,
    [PROGRESS_BAR_PROPERTIES.steps]: String(steps),
  };
}

const isCompleteAnimation = (animation: Animation) =>
  "animationName" in animation && animation.animationName === COMPLETE_ANIMATION;

// Calls done once the complete animation on element ends or is cancelled, or, where none runs
// (no stylesheet, or not rendered), after holdMs. Returns a function that cancels the wait. The
// animation starts at the next style update, which a busy main thread delays, so a timer set
// as the state changes can end before the fade does.
const afterComplete = (element: HTMLElement, holdMs: number, done: () => void): (() => void) => {
  const animation =
    typeof element.getAnimations === "function"
      ? element.getAnimations().find(isCompleteAnimation)
      : undefined;
  if (animation === undefined) {
    const timeout = setTimeout(done, holdMs);
    return () => clearTimeout(timeout);
  }
  let waiting = true;
  const end = () => {
    if (waiting) {
      waiting = false;
      done();
    }
  };
  animation.finished.then(end, end);
  return () => {
    waiting = false;
  };
};

// A progress bar whose indeterminate segment, full hold and fade run from progressBar.css alone,
// so the same markup animates before any script runs; script writes geometry and colours as
// CSSOM properties, the timing and its whole-pixel travel (progressBarPixelProperties) as custom
// properties and the state as attributes, never style text, and drives no frames. update shows a
// value; report follows a progress state, hiding the bar while idle. Once measured work
// finishes, report holds the bar full through its full hold and fade, then follows the latest
// snapshot reported meanwhile, hiding the bar when there is none. The caller owns the
// coordinate space, scaling and accessible label. This adapter imports no renderer and can mount
// before the game's Phaser module is loaded. Throws as checkProgressBarStyle and
// checkProgressMotion do, and on a negative or nonfinite fullMs or fadeMs.
export function createDomProgressBar(
  options: DomProgressBarOptions,
  parent: HTMLElement,
): {
  element: HTMLDivElement;
  // Repaints the bar in colours, in place, so its state, full hold and travel carry on. Throws a
  // RangeError unless colours has one fill per band.
  paint(colours: ProgressBarColours): void;
  remove(): void;
  report(snapshot: ProgressSnapshot): void;
  update(value: ProgressValue): void;
} {
  const { frame, style, timing } = options;
  checkOptions(style, timing);
  const document = parent.ownerDocument;
  const element = document.createElement("div");
  element.className = PROGRESS_BAR_CLASS;
  element.setAttribute("role", "progressbar");
  element.setAttribute("aria-valuemin", "0");
  element.setAttribute("aria-valuemax", "1");
  Object.assign(element.style, {
    backgroundColor: cssColour(style.frame, style.frameAlpha),
    height: `${frame.height}px`,
    left: `${frame.x}px`,
    pointerEvents: "none",
    position: "absolute",
    top: `${frame.y}px`,
    width: `${frame.width}px`,
  });
  if (timing !== undefined) {
    for (const [name, value] of Object.entries({
      ...timingProperties(timing),
      ...progressBarPixelProperties(style, timing, frame),
    })) {
      element.style.setProperty(name, value);
    }
  }
  const track = document.createElement("div");
  track.style.position = "absolute";
  track.style.backgroundColor = cssColour(style.track, style.trackAlpha);
  element.append(track);
  const segments: HTMLDivElement[] = [];
  const bands = style.fills.map((colour) => {
    const band = document.createElement("div");
    band.className = PROGRESS_BAR_BAND_CLASS;
    band.style.position = "absolute";
    band.style.overflow = "hidden";
    const segment = document.createElement("div");
    segment.style.height = "100%";
    segment.style.backgroundColor = cssColour(colour);
    band.append(segment);
    element.append(band);
    segments.push(segment);
    return band;
  });
  const place = (child: HTMLElement, rect: Rect) => {
    Object.assign(child.style, {
      height: `${rect.height}px`,
      left: `${rect.x - frame.x}px`,
      top: `${rect.y - frame.y}px`,
      width: `${rect.width}px`,
    });
  };
  const show = (state: ProgressBarState, value: number) => {
    const layout = progressBarLayout(style, frame, value);
    place(track, layout.track);
    bands.forEach((band, index) => {
      const rect = layout.fills[index];
      if (rect !== undefined) {
        place(band, rect);
      }
    });
    element.hidden = false;
    element.dataset.state = state;
    if (state === "pending") {
      element.removeAttribute("aria-valuenow");
    } else {
      element.setAttribute("aria-valuenow", String(layout.value));
    }
  };
  // While complete: cancels the wait for the hold and fade, and the latest snapshot reported
  // meanwhile.
  let completing: { cancel: () => void; latest: ProgressSnapshot } | undefined;
  const stopCompleting = () => {
    completing?.cancel();
    completing = undefined;
  };
  const update = (value: ProgressValue) => {
    stopCompleting();
    if (value !== undefined && Number.isFinite(value)) {
      show("determinate", value);
    } else {
      show("pending", 1);
    }
  };
  const hide = () => {
    element.hidden = true;
    element.dataset.state = "idle";
    element.removeAttribute("aria-valuenow");
  };
  const follow = (snapshot: ProgressSnapshot) => {
    if (snapshot.active) {
      update(snapshot.value);
    } else if (element.dataset.state === "determinate") {
      show("complete", 1);
      const holdMs = (timing?.fullMs ?? DEFAULT_FULL_MS) + (timing?.fadeMs ?? 0);
      const cancel = afterComplete(element, holdMs, () => {
        const latest = completing?.latest ?? IDLE;
        completing = undefined;
        follow(latest);
      });
      completing = { cancel, latest: IDLE };
    } else {
      hide();
    }
  };
  update(undefined);
  parent.append(element);
  return {
    element,
    paint(colours) {
      if (colours.fills.length !== segments.length) {
        throw new RangeError(
          `Progress bar colours need ${segments.length} fills, not ${colours.fills.length}`,
        );
      }
      element.style.backgroundColor = cssColour(colours.frame, colours.frameAlpha);
      track.style.backgroundColor = cssColour(colours.track, colours.trackAlpha);
      segments.forEach((segment, index) => {
        segment.style.backgroundColor = cssColour(colours.fills[index]!);
      });
    },
    remove() {
      stopCompleting();
      element.remove();
    },
    report(snapshot) {
      if (completing === undefined) {
        follow(snapshot);
      } else {
        completing.latest = snapshot;
      }
    },
    update,
  };
}

// The CSS length one frame unit stands for, for both axes or for each, such as var(--view-unit);
// omitted, a frame unit is one px.
export type ProgressBarMarkupUnit = string | { readonly x: string; readonly y: string };

export interface ProgressBarMarkupOptions extends DomProgressBarOptions {
  // The bar's id, which scopes the CSS: a letter, then letters, digits, - or _.
  readonly id: string;
  // The accessible name, as aria-label or as the ids aria-labelledby lists.
  readonly label?: string;
  readonly labelledBy?: string;
  // Markup the bar holds after its bands, such as a caller's own rule element.
  readonly trailingHtml?: string;
  readonly unit?: ProgressBarMarkupUnit;
}

const ID = /^[A-Za-z][\w-]*$/u;
const ATTRIBUTE_ESCAPES: Readonly<Record<string, string>> = {
  '"': "&quot;",
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
};
const attribute = (name: string, value: string) =>
  `${name}="${value.replaceAll(/["&<>]/gu, (character) => ATTRIBUTE_ESCAPES[character]!)}"`;
const declarations = (properties: Readonly<Record<string, string>>) =>
  Object.entries(properties)
    .map(([name, value]) => `  ${name}: ${value};\n`)
    .join("");
const rule = (selector: string, properties: Readonly<Record<string, string>>) =>
  `${selector} {\n${declarations(properties)}}\n`;

// createDomProgressBar's pending markup for a page to hold before any script runs, as html, and
// the geometry, colours and timing it writes as CSS rules scoped to the bar's id, with no style
// attribute, so a self-only style policy admits it. The bar is absolute at frame; the track and
// the bands spanning it (progressBarLayout(style, frame, 1)) are absolute within it; each band
// clips its segment, which fills the band's height. In px, timing also sets
// progressBarPixelProperties, so the segment steps a whole pixel at a time; in another unit the
// segment is timing.segment of the track wide and travels continuously. The page also loads
// progressBar.css, which animates the segment. Pure, for build time. Throws as
// createDomProgressBar does, and on an id outside its form.
export function progressBarMarkup(options: ProgressBarMarkupOptions): {
  css: string;
  html: string;
} {
  const { frame, id, label, labelledBy, style, timing, trailingHtml = "", unit } = options;
  checkOptions(style, timing);
  if (!ID.test(id)) {
    throw new RangeError(`Progress bar id must be a letter, then letters, digits, - or _: ${id}`);
  }
  const unitX = typeof unit === "string" ? unit : unit?.x;
  const unitY = typeof unit === "string" ? unit : unit?.y;
  const length = (value: number, perUnit: string | undefined) =>
    perUnit === undefined ? `${value}px` : `calc(${value} * ${perUnit})`;
  const box = (rect: Rect, origin: Point) => ({
    height: length(rect.height, unitY),
    left: length(rect.x - origin.x, unitX),
    top: length(rect.y - origin.y, unitY),
    width: length(rect.width, unitX),
  });
  const layout = progressBarLayout(style, frame, 1);
  const bar = `#${id}`;
  const track = `${bar} > :first-child`;
  const bands = `${bar} > .${PROGRESS_BAR_BAND_CLASS}`;
  const css = [
    rule(bar, {
      position: "absolute",
      ...box(frame, { x: 0, y: 0 }),
      "background-color": cssColour(style.frame, style.frameAlpha),
      "pointer-events": "none",
      ...(timing === undefined ? {} : timingProperties(timing)),
      ...(timing === undefined || unit !== undefined
        ? {}
        : progressBarPixelProperties(style, timing, frame)),
    }),
    rule(`${track},\n${bands}`, { position: "absolute" }),
    rule(track, {
      ...box(layout.track, frame),
      "background-color": cssColour(style.track, style.trackAlpha),
    }),
    rule(bands, { overflow: "hidden" }),
    rule(`${bands} > *`, { height: "100%" }),
    ...layout.fills.flatMap((fill, index) => [
      rule(`${bar} > :nth-child(${index + 2})`, box(fill, frame)),
      rule(`${bar} > :nth-child(${index + 2}) > *`, {
        "background-color": cssColour(style.fills[index]!),
      }),
    ]),
  ].join("");
  const html = [
    `<div ${attribute("id", id)} class="${PROGRESS_BAR_CLASS}" data-state="pending"`,
    ' role="progressbar"',
    label === undefined ? "" : ` ${attribute("aria-label", label)}`,
    labelledBy === undefined ? "" : ` ${attribute("aria-labelledby", labelledBy)}`,
    ' aria-valuemin="0" aria-valuemax="1"><div></div>',
    style.fills.map(() => `<div class="${PROGRESS_BAR_BAND_CLASS}"><div></div></div>`).join(""),
    trailingHtml,
    "</div>",
  ].join("");
  return { css, html };
}
