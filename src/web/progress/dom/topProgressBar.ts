// The single top loading bar: createDomProgressBar in a host along the top of the page or the
// play area, below the top safe-area inset (ui.css --ui-edge-offset-top), stretched to its
// parent's width, named for assistive technology, following a
// progress source and optionally repainted in dimmed colours, such as under a modal window.
import type { ProgressSource } from "../../../progressState.ts";
import {
  createDomProgressBar,
  type DomProgressBarOptions,
  type ProgressBarColours,
} from "./progressBar.ts";

// The top edge offset, else the frame's top inset, else the screen's, for a page without ui.css.
const TOP_EDGE = "var(--ui-edge-offset-top, var(--inset-top, env(safe-area-inset-top, 0px)))";

export interface TopProgressBarDim {
  // The colours under the dim, from the bar's current colours.
  colours(colours: ProgressBarColours): ProgressBarColours;
  // Whether the dim applies: read on mount, at each report and on repaint().
  active(): boolean;
}

export interface TopProgressBarContext extends DomProgressBarOptions {
  // A class for the host, for the game's stacking and other rules.
  readonly className?: string;
  readonly dim?: TopProgressBarDim;
  // The accessible name. Default: the parent's aria-label, else the document's title, read at
  // each report.
  readonly label?: string;
  // fixed (the default): the host sits at the top left of the viewport, for a parent that spans
  // it, such as the document element. absolute: at the top left of the parent, which positions it.
  // Either way it sits the top edge offset down, for a parent at the screen's top edge.
  readonly position?: "absolute" | "fixed";
  // How the frame follows the parent's size, which a ResizeObserver tracks. width: the frame's
  // width stretches to the parent's and its height stays in CSS px. both: the height also scales,
  // by the stretch or, given viewHeight (the parent's height in frame units), by the smaller of
  // the stretch and the parent's height over viewHeight.
  readonly scale: "both" | "width";
  readonly viewHeight?: number;
}

export interface TopProgressBar {
  // The progressbar element, inside the host, for the game's own decoration.
  readonly bar: HTMLDivElement;
  // The host, which the frame's coordinates are in.
  readonly element: HTMLDivElement;
  dispose(): void;
  // Rereads dim.active() and repaints when it changed.
  repaint(): void;
  // Replaces the bar's colours in place, dimmed while the dim applies.
  setColours(colours: ProgressBarColours): void;
}

/**
 * Mount the loading bar along the top of parent, following progress until disposed. Throws as
 * createDomProgressBar does, and on a viewHeight that is not positive and finite.
 */
export function mountTopProgressBar(
  context: TopProgressBarContext,
  progress: ProgressSource,
  parent: HTMLElement,
): TopProgressBar {
  const { className, dim, frame, label, position = "fixed", scale, viewHeight } = context;
  if (viewHeight !== undefined && !(Number.isFinite(viewHeight) && viewHeight > 0)) {
    throw new RangeError(`Top progress bar view height must be positive and finite: ${viewHeight}`);
  }
  const document = parent.ownerDocument;
  const width = frame.x + frame.width;
  const host = document.createElement("div");
  if (className !== undefined) {
    host.className = className;
  }
  Object.assign(host.style, {
    height: `${frame.y + frame.height}px`,
    left: "0px",
    pointerEvents: "none",
    position,
    top: TOP_EDGE,
    transformOrigin: "0 0",
    width: `${width}px`,
  });
  parent.append(host);
  const bar = createDomProgressBar(context, host);
  let colours: ProgressBarColours = context.style;
  let dimmed = dim?.active() ?? false;
  const paint = () => bar.paint(dimmed && dim !== undefined ? dim.colours(colours) : colours);
  if (dimmed) {
    paint();
  }
  const repaint = () => {
    const next = dim?.active() ?? false;
    if (next !== dimmed) {
      dimmed = next;
      paint();
    }
  };
  const name = () => {
    bar.element.setAttribute(
      "aria-label",
      label ?? parent.getAttribute("aria-label") ?? document.title,
    );
  };
  name();
  const place = () => {
    const across = parent.clientWidth / width;
    if (scale === "width") {
      host.style.transform = `scaleX(${across})`;
      return;
    }
    const down =
      viewHeight === undefined ? across : Math.min(across, parent.clientHeight / viewHeight);
    host.style.transform = `scale(${across}, ${down})`;
  };
  const Observer = document.defaultView?.ResizeObserver;
  const observer = Observer === undefined ? undefined : new Observer(place);
  observer?.observe(parent);
  place();
  const stop = progress.subscribe((snapshot) => {
    repaint();
    name();
    bar.report(snapshot);
  });
  let disposed = false;
  return {
    bar: bar.element,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      stop();
      observer?.disconnect();
      bar.remove();
      host.remove();
    },
    element: host,
    repaint,
    setColours(next) {
      colours = next;
      paint();
    },
  };
}
