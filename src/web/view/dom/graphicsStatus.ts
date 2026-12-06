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
