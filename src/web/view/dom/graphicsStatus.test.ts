import { expect, it, vi } from "vitest";

import { formatGraphicsDiagnostics, readGraphicsStatus } from "./graphicsStatus.ts";

function webgl(renderer: string, options: { version?: 2; masked?: boolean } = {}) {
  const getParameter = vi.fn(() => renderer);
  const getExtension = vi.fn(() => (options.masked ? null : { UNMASKED_RENDERER_WEBGL: 0x9246 }));
  const isContextLost = vi.fn(() => false);
  const context = {
    getExtension,
    getParameter,
    isContextLost,
    ...(options.version === 2 ? { texStorage2D: vi.fn() } : {}),
  } as unknown as WebGLRenderingContext;
  return { context, getExtension, getParameter, isContextLost };
}

it.each([
  ["ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11, D3D11)", "hardware"],
  ["ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)", "hardware"],
  ["ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)", "software"],
  ["Mesa Intel(R) UHD Graphics (llvmpipe)", "software"],
  ["Microsoft Basic Render Driver", "software"],
  ["WebKit WebGL", "unknown"],
  ["Apple GPU", "unknown"],
] as const)("classifies existing renderer %s as %s", (renderer, acceleration) => {
  const { context, getExtension, getParameter } = webgl(renderer, { version: 2 });
  expect(readGraphicsStatus(context)).toEqual({ api: "webgl2", acceleration });
  expect(getExtension).toHaveBeenCalledWith("WEBGL_debug_renderer_info");
  expect(getParameter).toHaveBeenCalledWith(0x9246);
});

it("keeps absent and Canvas 2D contexts separate without inferring acceleration", () => {
  expect(readGraphicsStatus(null)).toEqual({ api: "unknown", acceleration: "unknown" });
  expect(readGraphicsStatus({} as CanvasRenderingContext2D)).toEqual({
    api: "canvas2d",
    acceleration: "unknown",
  });
});

it("reports masked, lost and throwing contexts as unknown without stale driver text", () => {
  const { context: masked, getParameter: readMasked } = webgl("GeForce GTX 1650", { masked: true });
  expect(readGraphicsStatus(masked)).toEqual({ api: "webgl", acceleration: "unknown" });
  expect(readMasked).not.toHaveBeenCalled();

  const { context, getExtension, isContextLost } = webgl("GeForce GTX 1650");
  isContextLost.mockReturnValueOnce(true);
  expect(formatGraphicsDiagnostics(context)).toBe("Graphics: Unknown\nGraphics API: WebGL");
  expect(getExtension).not.toHaveBeenCalled();
  getExtension.mockImplementationOnce(() => {
    throw new Error("Extension unavailable");
  });
  expect(readGraphicsStatus(context)).toEqual({ api: "webgl", acceleration: "unknown" });
  isContextLost.mockReturnValueOnce(false).mockReturnValueOnce(true);
  expect(formatGraphicsDiagnostics(context)).toBe("Graphics: Unknown\nGraphics API: WebGL");
});

it("returns sanitized driver text only in the copy payload", () => {
  const { context } = webgl("GeForce GTX 1650\n\u202Eextra");
  expect(readGraphicsStatus(context)).toEqual({ api: "webgl", acceleration: "hardware" });
  expect(formatGraphicsDiagnostics(context)).toBe(
    "Graphics: Hardware\nGraphics API: WebGL\nGraphics driver: GeForce GTX 1650 extra",
  );
});
