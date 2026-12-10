import {
  textRoleProperties,
  type TextStyle,
  type UiColour,
  uiColourValue,
} from "../../../ui/uiTheme.ts";
import { writeLayoutProperties } from "./layoutProperties.ts";

// The shared Settings words live in the pure ui/fpsCounter, for callers without the DOM.
export { FPS_COUNTER_TEXT } from "../../../ui/fpsCounter.ts";

// The readout's class. ui.css fixes it at the window's bottom-right corner, 8 CSS px in from the
// screen's safe-area edges, above every layer of the page, and lets presses through.
export const FPS_READOUT_CLASS = "ui-fps-readout";

// The readout's look, from the game's palette and type. The readout is outside the game's UI
// layer, so its lengths are CSS px.
export interface FpsReadoutTheme {
  // A CSS font-family list, such as `"Silkscreen", monospace`.
  readonly fontFamily: string;
  // The label text role.
  readonly label: TextStyle;
  // The panel behind the text.
  readonly panel: UiColour;
  readonly text: UiColour;
}

export interface FpsReadoutOptions {
  readonly sample: () => number;
  readonly intervalMs: number;
  // Receives rounded FPS. The default writes the number alone.
  readonly format?: (fps: number) => string;
  readonly theme: FpsReadoutTheme;
}

export interface FpsReadout {
  setVisible(visible: boolean): void;
  // Stops sampling and removes the readout.
  dispose(): void;
}

// The FPS readout: an element after <body>, so the frame turn, which turns <body>, leaves it in
// the window's bottom-right corner. It starts hidden, samples once on show and every intervalMs
// on the document's clock while shown. It is aria-hidden: a diagnostic that changes several times
// a second is not announced. Throws, before adding anything, on an invalid interval or theme.
export function mountFpsReadout(options: FpsReadoutOptions, document: Document): FpsReadout {
  const { format = String, intervalMs, sample, theme } = options;
  const view = document.defaultView;
  if (view === null) {
    throw new Error("FPS readout requires a document window");
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new RangeError("FPS readout interval must be a positive 32-bit integer in milliseconds");
  }
  if (theme.fontFamily.trim() === "") {
    throw new RangeError("FPS readout font family must not be empty");
  }
  const properties = {
    "--ui-fps-readout-font-family": theme.fontFamily,
    "--ui-fps-readout-panel": uiColourValue("FPS readout panel", theme.panel),
    "--ui-fps-readout-text": uiColourValue("FPS readout text", theme.text),
    ...textRoleProperties({ label: theme.label }),
  };
  const element = document.createElement("div");
  element.className = FPS_READOUT_CLASS;
  element.setAttribute("aria-hidden", "true");
  element.hidden = true;
  writeLayoutProperties(properties, element);
  document.documentElement.append(element);

  let disposed = false;
  let stop: (() => void) | undefined;
  const hide = () => {
    const release = stop;
    stop = undefined;
    release?.();
    element.hidden = true;
  };

  return {
    dispose() {
      disposed = true;
      hide();
      element.remove();
    },
    setVisible(visible) {
      if (disposed || visible === (stop !== undefined)) {
        return;
      }
      if (!visible) {
        hide();
        return;
      }
      const paint = () => {
        if (stop === release) {
          const text = format(Math.round(sample()));
          if (stop === release) {
            element.textContent = text;
          }
        }
      };
      const timer = view.setInterval(paint, intervalMs);
      const release = () => view.clearInterval(timer);
      stop = release;
      try {
        element.hidden = false;
        paint();
      } catch (error) {
        if (stop === release) {
          hide();
        }
        throw error;
      }
    },
  };
}
