// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";

import { FPS_COUNTER_TEXT as PURE_FPS_COUNTER_TEXT } from "../../../ui/fpsCounter.ts";
import { bindFpsReadout, FPS_COUNTER_TEXT } from "./fpsReadout.ts";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it("paints a rounded value on show and samples only while visible", () => {
  vi.useFakeTimers();
  const element = document.createElement("output");
  element.setAttribute("aria-label", "Frame rate");
  document.body.append(element);
  const sample = vi.fn(() => 59.6);
  const readout = bindFpsReadout({ intervalMs: 250, sample }, element);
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
  expect(element.isConnected).toBe(true);
  expect(element.getAttribute("aria-label")).toBe("Frame rate");
});

it("uses the element's document clock and formats the rounded sample", () => {
  const owner = document.implementation.createHTMLDocument();
  const interval = vi.fn(() => 42);
  const clear = vi.fn();
  Object.defineProperty(owner, "defaultView", {
    value: { clearInterval: clear, setInterval: interval },
  });
  const element = owner.createElement("output");
  const format = vi.fn((fps: number) => `${fps} FPS`);
  const readout = bindFpsReadout({ format, intervalMs: 500, sample: () => 47.8 }, element);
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
  const element = document.createElement("output");
  const sample = vi.fn(() => {
    throw new Error("sample failed");
  });
  const readout = bindFpsReadout({ intervalMs: 500, sample }, element);
  expect(() => readout.setVisible(true)).toThrow("sample failed");
  expect(element.hidden).toBe(true);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledOnce();
  readout.dispose();
});

it("discards a sample that disposes the readout", () => {
  vi.useFakeTimers();
  const element = document.createElement("output");
  const sample = vi.fn(() => {
    readout.dispose();
    return 60;
  });
  const readout = bindFpsReadout({ intervalMs: 500, sample }, element);
  readout.setVisible(true);
  vi.advanceTimersByTime(500);
  expect(sample).toHaveBeenCalledOnce();
  expect(element.hidden).toBe(true);
  expect(element.textContent).toBe("");
});

it("re-exports the pure FPS counter words", () => {
  expect(FPS_COUNTER_TEXT).toBe(PURE_FPS_COUNTER_TEXT);
});
