import { createNativeButton } from "./nativeButton.ts";

export type GraphicsContext =
  CanvasRenderingContext2D | WebGLRenderingContext | WebGL2RenderingContext;

export interface GraphicsStatus {
  api: "canvas2d" | "unknown" | "webgl" | "webgl2";
  acceleration: "hardware" | "software" | "unknown";
}

const SOFTWARE = [
  /\b(?:swiftshader|llvmpipe|softpipe|swrast|lavapipe)\b/i,
  /\b(?:software rasterizer|microsoft basic render driver|d3d(?:11|12) warp)\b/i,
];
const HARDWARE = [
  /\b(?:geforce|quadro|radeon|intel\b.*\b(?:iris|uhd|hd graphics|arc))\b/i,
  /\b(?:apple [am]\d+|adreno\s*(?:\(tm\)\s*)?\d+|mali-[gt]\d+|powervr\s+(?:rogue|sgx))\b/i,
  /\bpowervr c-series cxtp-\d+(?:-\d+)?\b/i,
];

function probeGraphics(context: GraphicsContext | null | undefined): {
  status: GraphicsStatus;
  driver?: string;
} {
  if (context == null || !("getParameter" in context)) {
    return { status: { acceleration: "unknown", api: context == null ? "unknown" : "canvas2d" } };
  }
  const status: GraphicsStatus = {
    acceleration: "unknown",
    api: "texStorage2D" in context ? "webgl2" : "webgl",
  };
  try {
    if (context.isContextLost()) {
      return { status };
    }
    const extension = context.getExtension("WEBGL_debug_renderer_info");
    if (!extension) {
      return { status };
    }
    const value: unknown = context.getParameter(extension.UNMASKED_RENDERER_WEBGL);
    if (typeof value !== "string" || context.isContextLost()) {
      return { status };
    }
    const driver = value.replace(/[\p{Cc}\p{Bidi_Control}\s]+/gu, " ").trim();
    if (!driver) {
      return { status };
    }
    if (SOFTWARE.some((pattern) => pattern.test(driver))) {
      status.acceleration = "software";
    } else if (HARDWARE.some((pattern) => pattern.test(driver))) {
      status.acceleration = "hardware";
    }
    return { driver: driver.slice(0, 240), status };
  } catch {
    return { status };
  }
}

/** Read the game's current rendering context. The status has no driver identifier. */
export function readGraphicsStatus(context: GraphicsContext | null | undefined): GraphicsStatus {
  return probeGraphics(context).status;
}

const API_LABELS: Record<GraphicsStatus["api"], string> = {
  canvas2d: "Canvas 2D",
  unknown: "Unknown",
  webgl: "WebGL",
  webgl2: "WebGL 2",
};
const ACCELERATION_LABELS: Record<GraphicsStatus["acceleration"], string> = {
  hardware: "Hardware",
  software: "Software",
  unknown: "Unknown",
};

/** Call on the user's Copy diagnostics action. The returned text may include the renderer name. */
export function formatGraphicsDiagnostics(context: GraphicsContext | null | undefined): string {
  const { driver, status } = probeGraphics(context);
  const lines = [
    `Graphics: ${ACCELERATION_LABELS[status.acceleration]}`,
    `Graphics API: ${API_LABELS[status.api]}`,
  ];
  if (driver) {
    lines.push(`Graphics driver: ${driver}`);
  }
  return lines.join("\n");
}

export interface GraphicsCopyAction {
  readonly label: string;
  activate(): void;
}

export interface GraphicsCopyControl {
  readonly element: HTMLElement;
  dispose(): void;
}

export interface GraphicsStatusOptions {
  readonly getContext: () => GraphicsContext | null | undefined;
  readonly createCopyAction?: (action: GraphicsCopyAction) => GraphicsCopyControl;
}

export interface GraphicsStatusView {
  readonly element: HTMLDivElement;
  refresh(): void;
  dispose(): void;
}

function nativeCopyAction(document: Document, action: GraphicsCopyAction): GraphicsCopyControl {
  const element = createNativeButton(document, action.label);
  element.addEventListener("click", action.activate);
  return {
    dispose: () => element.removeEventListener("click", action.activate),
    element,
  };
}

/** Render the status and one copy action inside the supplied settings slot. */
export function mountGraphicsStatus(
  options: GraphicsStatusOptions,
  parent: HTMLElement,
): GraphicsStatusView {
  const document = parent.ownerDocument;
  const element = document.createElement("div");
  element.className = "game-kit-graphics-status";
  const row = document.createElement("div");
  row.className = "game-kit-graphics-row";
  Object.assign(row.style, {
    alignItems: "center",
    display: "flex",
    flexWrap: "wrap",
    gap: "0.5em",
  });
  const summary = document.createElement("span");
  summary.setAttribute("role", "status");
  const feedback = document.createElement("span");
  feedback.setAttribute("role", "status");
  const manual = document.createElement("textarea");
  manual.setAttribute("aria-label", "Graphics diagnostics");
  manual.readOnly = true;
  manual.hidden = true;
  manual.style.maxWidth = "100%";
  manual.style.font = "inherit";
  let busy = false;
  let disposed = false;

  const copy = async () => {
    feedback.textContent = "";
    manual.value = "";
    manual.hidden = true;
    const text = formatGraphicsDiagnostics(options.getContext());
    let copied = false;
    try {
      const clipboard = document.defaultView?.navigator.clipboard;
      if (clipboard) {
        await clipboard.writeText(text);
        copied = true;
      }
    } catch {
      // The browser can refuse clipboard access even when the API is present.
    }
    if (disposed) {
      return;
    }
    if (copied) {
      feedback.textContent = "Diagnostics copied.";
      return;
    }
    manual.value = text;
    manual.hidden = false;
    feedback.textContent = "Copy the diagnostics from the text field.";
    if (element.contains(document.activeElement)) {
      manual.select();
      manual.scrollIntoView({ behavior: "instant", block: "nearest", inline: "nearest" });
    }
  };

  const action: GraphicsCopyAction = {
    activate() {
      if (disposed || busy) {
        return;
      }
      busy = true;
      void copy().then(
        () => {
          busy = false;
        },
        () => {
          busy = false;
          if (!disposed) {
            feedback.textContent = "Graphics diagnostics are unavailable.";
          }
        },
      );
    },
    label: "Copy diagnostics",
  };
  const control = options.createCopyAction?.(action) ?? nativeCopyAction(document, action);
  row.append(summary, control.element);
  element.append(row, feedback, manual);
  const refresh = () => {
    if (!disposed) {
      const { acceleration, api } = readGraphicsStatus(options.getContext());
      summary.textContent = `Graphics: ${ACCELERATION_LABELS[acceleration]} · ${API_LABELS[api]}`;
    }
  };
  refresh();
  parent.append(element);
  return {
    dispose() {
      if (!disposed) {
        disposed = true;
        try {
          control.dispose();
        } finally {
          element.remove();
        }
      }
    },
    element,
    refresh,
  };
}
