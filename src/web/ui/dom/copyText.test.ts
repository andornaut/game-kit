// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from "vitest";

import { copyText } from "./copyText.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

it("copies to the clipboard and leaves the manual field hidden and empty", async () => {
  const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const manual = document.createElement("textarea");
  manual.value = "stale";
  await expect(copyText({ document, manual }, "build 1")).resolves.toBe("copied");
  expect(writeText).toHaveBeenCalledExactlyOnceWith("build 1");
  expect(manual.hidden).toBe(true);
  expect(manual.value).toBe("");
});

it("fills and shows the manual field when the clipboard refuses, unless it was removed", async () => {
  vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
  const manual = document.createElement("textarea");
  document.body.append(manual);
  const copying = copyText({ document, manual }, "build 1");
  expect(manual.hidden).toBe(true);
  await expect(copying).resolves.toBe("manual");
  expect(manual.hidden).toBe(false);
  expect(manual.value).toBe("build 1");
  const removed = copyText({ document, manual }, "build 2");
  manual.remove();
  await expect(removed).resolves.toBe("manual");
  expect(manual.hidden).toBe(true);
  expect(manual.value).toBe("");
});

it("reports a manual copy where the page has no window or clipboard", async () => {
  await expect(copyText({ document: { defaultView: null } }, "build 1")).resolves.toBe("manual");
  const page = { navigator: {} } as unknown as Window & typeof globalThis;
  await expect(copyText({ document: { defaultView: page } }, "build 1")).resolves.toBe("manual");
});
