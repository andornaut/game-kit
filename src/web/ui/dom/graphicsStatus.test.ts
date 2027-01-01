// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../input/modalInput.ts";
import { bindHoldAction, createActionRoot } from "./controls/actionRoot.ts";
import {
  formatGraphicsDiagnostics,
  GRAPHICS_STATUS_CLASSES,
  type GraphicsStatusOptions,
  mountGraphicsStatus,
  readGraphicsStatus,
} from "./graphicsStatus.ts";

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
  ["PowerVR C-Series CXTP-48-1536", "hardware"],
  ["ANGLE (Imagination Technologies, Vulkan 1.4 (PowerVR C-Series CXTP-48-1536 MC1))", "hardware"],
  ["PowerVR C-Series CXTP-48-1536 (SwiftShader)", "software"],
  ["ANGLE (Imagination Technologies, PowerVR D-Series DXT-48-1536, OpenGL ES 3.2)", "hardware"],
  ["PowerVR D-Series DXT-48-1536 (SwiftShader)", "software"],
  ["PowerVR D-Series", "unknown"],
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

it("refreshes the shared row and delegates exactly one copy to the supplied action", async () => {
  const parent = document.createElement("div");
  const { context } = webgl("GeForce GTX 1650");
  const getContext = vi.fn<() => WebGLRenderingContext | null>(() => null);
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const dispose = vi.fn();
  const element = document.createElement("button");
  const createCopyAction = vi.fn<NonNullable<GraphicsStatusOptions["createCopyAction"]>>(() => ({
    dispose,
    element,
  }));
  const view = mountGraphicsStatus({ createCopyAction, getContext }, parent);
  try {
    expect(view.element.textContent).toContain("Graphics: Unknown");
    getContext.mockReturnValue(context);
    view.refresh();
    expect(view.element.textContent).toContain("Graphics: Hardware · WebGL");
    expect(view.element.textContent).not.toContain("GeForce");
    expect(view.element.querySelectorAll("button")).toHaveLength(1);
    expect(view.copy).toBe(element);
    expect(element.classList.contains(GRAPHICS_STATUS_CLASSES.copy)).toBe(true);
    element.click();
    expect(writeText).not.toHaveBeenCalled();
    const [action] = createCopyAction.mock.calls[0]!;
    expect(action.label).toBe("Copy diagnostics");
    action.activate();
    action.activate();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("GeForce GTX 1650"));
    await vi.waitFor(() => {
      expect(
        Array.from(view.element.querySelectorAll("[role=status]"), (status) => status.textContent),
      ).toEqual(["Graphics: Hardware · WebGL", "Diagnostics copied."]);
    });
    expect(view.element.querySelector("textarea")!.hidden).toBe(true);
    view.dispose();
    view.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(parent.childElementCount).toBe(0);
  } finally {
    view.dispose();
    writeText.mockRestore();
  }
});

it("confirms each successful copy for three seconds", async () => {
  vi.useFakeTimers();
  const parent = document.createElement("div");
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const view = mountGraphicsStatus({ bindHoldAction, getContext: () => null }, parent);
  const press = async () => {
    view.copy.click();
    expect(view.feedback.textContent).toBe("");
    await vi.advanceTimersByTimeAsync(0);
  };
  try {
    await press();
    expect(view.feedback.textContent).toBe("Diagnostics copied.");
    await vi.advanceTimersByTimeAsync(2000);
    // A second copy shows its own confirmation for the full time.
    await press();
    await vi.advanceTimersByTimeAsync(2999);
    expect(view.feedback.textContent).toBe("Diagnostics copied.");
    await vi.advanceTimersByTimeAsync(1);
    expect(view.feedback.textContent).toBe("");

    // A confirmation's timer does not clear the message of a later failed copy.
    await press();
    writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
    await press();
    await vi.advanceTimersByTimeAsync(3000);
    expect(view.feedback.textContent).toBe("Copy the diagnostics from the text field.");

    await press();
    expect(vi.getTimerCount()).toBe(1);
    view.dispose();
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    view.dispose();
    writeText.mockRestore();
    vi.useRealTimers();
  }
});

it("scrolls a selected fallback into view only while the graphics row owns focus", async () => {
  const parent = document.createElement("div");
  const otherControl = document.createElement("button");
  parent.append(otherControl);
  document.body.append(parent);
  const { context } = webgl("GeForce GTX 1650");
  let reject!: () => void;
  const pending = () =>
    new Promise<void>((_, fail) => {
      reject = () => fail(new Error("Clipboard denied"));
    });
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockImplementation(pending);
  const view = mountGraphicsStatus({ bindHoldAction, getContext: () => context }, parent);
  try {
    const button = view.element.querySelector("button")!;
    const manual = view.element.querySelector("textarea")!;
    const scrollIntoView = vi.spyOn(manual, "scrollIntoView").mockImplementation(() => {
      expect(manual.hidden).toBe(false);
      expect(manual.selectionStart).toBe(0);
      expect(manual.selectionEnd).toBe(manual.value.length);
    });
    expect(manual.hidden).toBe(true);
    button.focus();
    button.click();
    reject();
    await Promise.resolve();
    await Promise.resolve();
    expect(manual.hidden).toBe(false);
    expect(manual.readOnly).toBe(true);
    expect(manual.value).toContain("GeForce GTX 1650");
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({
      behavior: "instant",
      block: "nearest",
      inline: "nearest",
    });
    button.click();
    otherControl.focus();
    reject();
    await Promise.resolve();
    await Promise.resolve();
    expect(manual.hidden).toBe(false);
    expect(document.activeElement).toBe(otherControl);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);

    button.click();
    view.dispose();
    reject();
    await Promise.resolve();
    expect(manual.hidden).toBe(true);
    expect(manual.value).toBe("");
    expect(parent.childElementCount).toBe(1);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  } finally {
    view.dispose();
    writeText.mockRestore();
    parent.remove();
  }
});

it("binds the default copy button to the action root's admission", () => {
  const layer = document.createElement("div");
  document.body.append(layer);
  const gate = createModalInputGate();
  const actions = createActionRoot(
    { current: () => true, guard: { gate }, holdMs: 500, slopPx: () => 5 },
    layer,
  );
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const view = mountGraphicsStatus(
    { bindHoldAction: actions.bindHoldAction, getContext: () => null },
    layer,
  );
  try {
    const card = gate.open();
    expect(actions.resolveHold(view.copy)).toBeNull();
    view.copy.click();
    expect(writeText).not.toHaveBeenCalled();
    card.close();
    expect(actions.resolveHold(view.copy)?.element).toBe(view.copy);
    actions.assertBound();
    view.copy.click();
    expect(writeText).toHaveBeenCalledOnce();
    view.dispose();
    expect(actions.resolveHold(view.copy)).toBeNull();
  } finally {
    view.dispose();
    actions.dispose();
    writeText.mockRestore();
    layer.remove();
  }
});

it("binds the default copy button before its root to the root above it at each press", () => {
  // The settings page is built first; the root over it comes later.
  const layer = document.createElement("div");
  document.body.append(layer);
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const view = mountGraphicsStatus({ bindHoldAction, getContext: () => null }, layer);
  let covered = false;
  const actions = createActionRoot(
    {
      current: () => !covered,
      guard: { gate: createModalInputGate() },
      holdMs: 500,
      slopPx: () => 5,
    },
    layer,
  );
  try {
    actions.assertBound();
    // A view over the page, such as install steps, takes the root's admission from Copy.
    covered = true;
    view.copy.click();
    expect(actions.resolveHold(view.copy)).toBeNull();
    expect(writeText).not.toHaveBeenCalled();
    covered = false;
    view.copy.click();
    expect(writeText).toHaveBeenCalledOnce();
  } finally {
    view.dispose();
    actions.dispose();
    writeText.mockRestore();
    layer.remove();
  }
});

it("puts the build label first, then the status and the underlined copy action", () => {
  const parent = document.createElement("div");
  const text = mountGraphicsStatus(
    { bindHoldAction, build: "v1.2.3 · 0123abcd", getContext: () => null },
    parent,
  );
  const label = document.createElement("p");
  const own = mountGraphicsStatus({ bindHoldAction, build: label, getContext: () => null }, parent);
  const none = mountGraphicsStatus({ bindHoldAction, getContext: () => null }, parent);
  try {
    const row = (view: ReturnType<typeof mountGraphicsStatus>) => [
      ...view.element.querySelector(`.${GRAPHICS_STATUS_CLASSES.row}`)!.children,
    ];
    expect(row(text)).toEqual([text.build, text.summary, text.copy]);
    expect(text.build?.className).toBe(GRAPHICS_STATUS_CLASSES.build);
    expect(text.build?.textContent).toBe("v1.2.3 · 0123abcd");
    expect(row(own)).toEqual([label, own.summary, own.copy]);
    expect(row(none)).toEqual([none.summary, none.copy]);
    expect(none.build).toBeUndefined();
    expect(text.copy.classList.contains(GRAPHICS_STATUS_CLASSES.copy)).toBe(true);
    expect([...text.element.children]).toEqual([
      text.element.firstElementChild,
      text.feedback,
      text.manual,
    ]);
  } finally {
    own.dispose();
    expect(label.isConnected).toBe(false);
    text.dispose();
    none.dispose();
  }
});

it("takes exactly one of a hold binding and a copy action", () => {
  const parent = document.createElement("div");
  const createCopyAction = () => ({ dispose: () => undefined, element: parent });
  const getContext = () => null;
  // @ts-expect-error Copy needs a hold binding or the game's own control.
  const neither: GraphicsStatusOptions = { getContext };
  // @ts-expect-error The game's own control is the game's to bind.
  const both: GraphicsStatusOptions = { bindHoldAction, createCopyAction, getContext };
  expect(() => mountGraphicsStatus(neither, parent)).toThrow(TypeError);
  expect(parent.childElementCount).toBe(0);
  expect(both.createCopyAction).toBe(createCopyAction);
});
