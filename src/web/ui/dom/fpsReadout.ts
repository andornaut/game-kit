// The FPS counter's Settings label and the help text below it, the same in every game.
export const FPS_COUNTER_TEXT = {
  label: "FPS counter",
  note: "Shows FPS in the bottom right.",
} as const;

export interface FpsReadoutOptions {
  readonly sample: () => number;
  readonly intervalMs: number;
  // Receives rounded FPS. The default writes the number alone.
  readonly format?: (fps: number) => string;
}

export interface FpsReadout {
  setVisible(visible: boolean): void;
  // Stops sampling and hides the caller's element.
  dispose(): void;
}

export function bindFpsReadout(options: FpsReadoutOptions, element: HTMLElement): FpsReadout {
  const { format = String, intervalMs, sample } = options;
  const view = element.ownerDocument.defaultView;
  if (view === null) {
    throw new Error("FPS readout requires a document window");
  }
  if (!Number.isInteger(intervalMs) || intervalMs < 1 || intervalMs > 2_147_483_647) {
    throw new RangeError("FPS readout interval must be a positive 32-bit integer in milliseconds");
  }
  let disposed = false;
  let stop: (() => void) | undefined;
  const hide = () => {
    const release = stop;
    stop = undefined;
    release?.();
    element.hidden = true;
  };
  hide();

  return {
    dispose() {
      disposed = true;
      hide();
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
