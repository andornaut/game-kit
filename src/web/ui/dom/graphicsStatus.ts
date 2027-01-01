import type { HoldActionBinding } from "../../input/dom/index.ts";
import { copyText } from "./copyText.ts";
import { createNativeButton } from "./nativeButton.ts";

export type GraphicsContext =
  CanvasRenderingContext2D | WebGLRenderingContext | WebGL2RenderingContext;

interface GraphicsStatus {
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
  /\bpowervr d-series dxt-\d+(?:-\d+)?\b/i,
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

interface GraphicsCopyAction {
  readonly label: string;
  activate(): void;
}

interface GraphicsCopyControl {
  readonly element: HTMLElement;
  dispose(): void;
}

// The class names ui.css styles: the row of build label, status and Copy diagnostics, the
// build label the status makes from a string, and the copy control, whoever creates it.
export const GRAPHICS_STATUS_CLASSES = {
  build: "game-kit-graphics-build",
  copy: "game-kit-graphics-copy",
  row: "game-kit-graphics-row",
  status: "game-kit-graphics-status",
} as const;

// How long the confirmation of a successful copy shows. A game may show the feedback in place of
// the summary, which returns when the confirmation clears.
const COPIED_MS = 3000;

interface GraphicsStatusParts {
  // The version or build label, first in reading and focus order: text, which the status wraps
  // in a span, or the game's own element, which it moves into the row.
  readonly build?: string | HTMLElement;
  readonly getContext: () => GraphicsContext | null | undefined;
}

// The game passes exactly one of bindHoldAction and createCopyAction, so Copy always holds.
// bindHoldAction binds the Kit's copy button, a native button that ui.css draws as an underlined
// text action, such as to the game's action root (ActionRoot.bindHoldAction), or root-free
// (actionRoot's bindHoldAction) when the status is built before or outside its root, so its
// presses and native clicks pass the owning root's admission and it holds at the Kit's 500 ms
// with no root above it. createCopyAction makes the game's own control, which it binds itself.
export type GraphicsStatusOptions = GraphicsStatusParts &
  (
    | { readonly bindHoldAction: HoldActionBinding; readonly createCopyAction?: never }
    | {
        readonly bindHoldAction?: never;
        readonly createCopyAction: (action: GraphicsCopyAction) => GraphicsCopyControl;
      }
  );

interface GraphicsStatusView {
  readonly element: HTMLDivElement;
  // The parts in reading order, for the game's layout and placement. The status owns them.
  readonly build: HTMLElement | undefined;
  readonly copy: HTMLElement;
  readonly feedback: HTMLElement;
  readonly manual: HTMLTextAreaElement;
  readonly summary: HTMLElement;
  refresh(): void;
  dispose(): void;
}

function nativeCopyAction(
  context: {
    readonly available: () => boolean;
    readonly bindHoldAction: HoldActionBinding;
    readonly document: Document;
  },
  action: GraphicsCopyAction,
): GraphicsCopyControl {
  const element = createNativeButton(context.document, action.label);
  element.addEventListener("click", action.activate);
  try {
    const unbind = context.bindHoldAction({
      activate: action.activate,
      available: context.available,
      element,
    });
    return {
      dispose() {
        element.removeEventListener("click", action.activate);
        unbind();
      },
      element,
    };
  } catch (error) {
    element.removeEventListener("click", action.activate);
    throw error;
  }
}

function buildLabel(document: Document, build: string | HTMLElement | undefined) {
  if (typeof build !== "string") {
    return build;
  }
  const element = document.createElement("span");
  element.className = GRAPHICS_STATUS_CLASSES.build;
  element.textContent = build;
  return element;
}

/**
 * Render the build label, the status and one copy action, in that order, inside the supplied
 * settings slot.
 */
export function mountGraphicsStatus(
  options: GraphicsStatusOptions,
  parent: HTMLElement,
): GraphicsStatusView {
  const document = parent.ownerDocument;
  const element = document.createElement("div");
  element.className = GRAPHICS_STATUS_CLASSES.status;
  const row = document.createElement("div");
  row.className = GRAPHICS_STATUS_CLASSES.row;
  const build = buildLabel(document, options.build);
  const summary = document.createElement("span");
  summary.setAttribute("role", "status");
  const feedback = document.createElement("span");
  feedback.setAttribute("role", "status");
  const manual = document.createElement("textarea");
  manual.setAttribute("aria-label", "Graphics diagnostics");
  manual.readOnly = true;
  manual.hidden = true;
  let busy = false;
  let disposed = false;
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  const confirmCopy = () => {
    feedback.textContent = "Diagnostics copied.";
    copiedTimer = setTimeout(() => {
      feedback.textContent = "";
    }, COPIED_MS);
  };

  const copy = async () => {
    clearTimeout(copiedTimer);
    feedback.textContent = "";
    const text = formatGraphicsDiagnostics(options.getContext());
    const result = await copyText({ document, manual }, text);
    // Disposal removes the field, so copyText leaves it hidden and empty.
    if (disposed) {
      return;
    }
    if (result === "copied") {
      confirmCopy();
      return;
    }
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
  const control =
    options.createCopyAction === undefined
      ? nativeCopyAction(
          {
            available: () => !disposed && !busy,
            bindHoldAction: options.bindHoldAction,
            document,
          },
          action,
        )
      : options.createCopyAction(action);
  control.element.classList.add(GRAPHICS_STATUS_CLASSES.copy);
  row.append(...(build === undefined ? [] : [build]), summary, control.element);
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
    build,
    copy: control.element,
    dispose() {
      if (!disposed) {
        disposed = true;
        clearTimeout(copiedTimer);
        try {
          control.dispose();
        } finally {
          element.remove();
        }
      }
    },
    element,
    feedback,
    manual,
    refresh,
    summary,
  };
}
