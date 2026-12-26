// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";

import { FPS_READOUT_CLASS, type FpsReadoutTheme, mountFpsReadout } from "./fpsReadout.ts";

const theme: FpsReadoutTheme = {
  fontFamily: '"Silkscreen", monospace',
  label: { lineHeight: 16, size: 12, weight: 400 },
  panel: "#000000B3",
  text: 0xead4aa,
};

const readoutOf = (owner: Document) => owner.querySelector<HTMLElement>(`.${FPS_READOUT_CLASS}`)!;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const element of document.querySelectorAll(`.${FPS_READOUT_CLASS}`)) {
    element.remove();
  }
});

it("mounts a hidden, aria-hidden readout after <body> carrying the game's theme", () => {
  const readout = mountFpsReadout({ intervalMs: 250, sample: () => 60, theme }, document);
  const element = readoutOf(document);
  expect(element.parentElement).toBe(document.documentElement);
  expect(element.previousElementSibling).toBe(document.body);
  expect(element.className).toBe(FPS_READOUT_CLASS);
  expect(element.getAttribute("aria-hidden")).toBe("true");
  expect(element.hidden).toBe(true);
  expect(
    Object.fromEntries(
      [
        "--ui-fps-readout-font-family",
        "--ui-fps-readout-panel",
        "--ui-fps-readout-text",
        "--ui-text-label-line-height",
        "--ui-text-label-size",
        "--ui-text-label-weight",
      ].map((name) => [name, element.style.getPropertyValue(name)]),
    ),
  ).toEqual({
    "--ui-fps-readout-font-family": '"Silkscreen", monospace',
    "--ui-fps-readout-panel": "#000000b3",
    "--ui-fps-readout-text": "#ead4aa",
    "--ui-text-label-line-height": "16",
    "--ui-text-label-size": "12",
    "--ui-text-label-weight": "400",
  });
  readout.dispose();
  expect(element.isConnected).toBe(false);
});

it.each<[string, Partial<FpsReadoutTheme>, number]>([
  ["panel", { panel: "black" }, 250],
  ["text", { text: 0x1000000 }, 250],
  ["font family", { fontFamily: " " }, 250],
  ["label", { label: { lineHeight: 16, size: 0, weight: 400 } }, 250],
  ["interval", {}, 0],
])("throws on an invalid %s before mounting", (_, change, intervalMs) => {
  expect(() =>
    mountFpsReadout({ intervalMs, sample: () => 60, theme: { ...theme, ...change } }, document),
  ).toThrow(RangeError);
  expect(document.querySelector(`.${FPS_READOUT_CLASS}`)).toBeNull();
});

it("paints a rounded value on show and samples only while visible", () => {
  vi.useFakeTimers();
  const sample = vi.fn(() => 59.6);
  const readout = mountFpsReadout({ intervalMs: 250, sample, theme }, document);
  const element = readoutOf(document);
  expect(element.hidden).toBe(true);
  vi.advanceTimersByTime(500);
  expect(sample).not.toHaveBeenCalled();

  readout.setVisible(true);
  expect(element.hidden).toBe(false);
  expect(element.textContent).toBe("60");
  vi.advanceTimersByTime(150);
  readout.setVisible(true);
  expect(sample).toHaveBeenCalledOnce();
  sample.mockReturnValue(47.4);
  vi.advanceTimersByTime(100);
  expect(sample).toHaveBeenCalledTimes(2);
  expect(element.textContent).toBe("47");
  readout.setVisible(false);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledTimes(2);

  sample.mockReturnValue(30.2);
  readout.setVisible(true);
  expect(element.textContent).toBe("30");
  expect(sample).toHaveBeenCalledTimes(3);
  readout.dispose();
  readout.dispose();
  readout.setVisible(true);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledTimes(3);
  expect(element.hidden).toBe(true);
  expect(element.isConnected).toBe(false);
});

it("uses the document's clock and formats the rounded sample", () => {
  const owner = document.implementation.createHTMLDocument();
  const interval = vi.fn(() => 42);
  const clear = vi.fn();
  Object.defineProperty(owner, "defaultView", {
    value: { clearInterval: clear, setInterval: interval },
  });
  const format = vi.fn((fps: number) => `${fps} FPS`);
  const readout = mountFpsReadout({ format, intervalMs: 500, sample: () => 47.8, theme }, owner);
  const element = readoutOf(owner);
  try {
    readout.setVisible(true);
    expect(format).toHaveBeenCalledWith(48);
    expect(element.textContent).toBe("48 FPS");
    expect(interval).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 500);
    readout.setVisible(false);
    expect(clear).toHaveBeenCalledExactlyOnceWith(42);
  } finally {
    readout.dispose();
  }
});

it("releases its interval if the initial sample fails", () => {
  vi.useFakeTimers();
  const sample = vi.fn(() => {
    throw new Error("sample failed");
  });
  const readout = mountFpsReadout({ intervalMs: 500, sample, theme }, document);
  const element = readoutOf(document);
  expect(() => readout.setVisible(true)).toThrow("sample failed");
  expect(element.hidden).toBe(true);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledOnce();
  readout.dispose();
});

it("discards a sample that disposes the readout", () => {
  vi.useFakeTimers();
  const sample = vi.fn(() => {
    readout.dispose();
    return 60;
  });
  const readout = mountFpsReadout({ intervalMs: 500, sample, theme }, document);
  const element = readoutOf(document);
  readout.setVisible(true);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledOnce();
  expect(element.hidden).toBe(true);
  expect(element.textContent).toBe("");
});

it("shows Idle at once and samples only while the loop runs", () => {
  vi.useFakeTimers();
  const sample = vi.fn(() => 60);
  const format = (fps: number) => `${fps} FPS`;
  const readout = mountFpsReadout({ format, intervalMs: 500, sample, theme }, document);
  const element = readoutOf(document);
  readout.setLoopState("idle");
  expect(element.textContent).toBe("");
  readout.setVisible(true);
  expect(element.textContent).toBe("Idle");
  vi.advanceTimersByTime(5_000);
  expect(sample).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);

  readout.setLoopState("running");
  readout.setLoopState("running");
  expect(element.textContent).toBe("60 FPS");
  expect(sample).toHaveBeenCalledOnce();
  sample.mockReturnValue(30);
  vi.advanceTimersByTime(500);
  expect(element.textContent).toBe("30 FPS");

  readout.setLoopState("hidden");
  vi.advanceTimersByTime(5_000);
  expect(element.textContent).toBe("30 FPS");
  expect(sample).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
  readout.setLoopState("running");
  expect(sample).toHaveBeenCalledTimes(3);

  readout.setVisible(false);
  readout.setLoopState("idle");
  readout.setLoopState("running");
  readout.dispose();
  readout.setLoopState("idle");
  vi.advanceTimersByTime(5_000);
  expect(sample).toHaveBeenCalledTimes(3);
  expect(element.hidden).toBe(true);
});

it("shows the game's own idle text", () => {
  const options = { idleText: "Asleep", intervalMs: 500, sample: () => 60, theme };
  const readout = mountFpsReadout(options, document);
  readout.setVisible(true);
  readout.setLoopState("idle");
  expect(readoutOf(document).textContent).toBe("Asleep");
});
