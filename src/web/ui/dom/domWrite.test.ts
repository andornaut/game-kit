// @vitest-environment happy-dom
import { expect, it } from "vitest";

import { writeAttribute, writeData, writeHidden, writeText } from "./domWrite.ts";

function watched() {
  const element = document.createElement("div");
  const observer = new MutationObserver(() => {});
  observer.observe(element, { attributes: true, childList: true, subtree: true });
  return { element, records: () => observer.takeRecords().length };
}

it("writes an attribute, a data value, hidden and text only where they differ", () => {
  const { element, records } = watched();
  const write = () => {
    writeAttribute("aria-label", "Pause", element);
    writeData("state", "idle", element);
    writeHidden(true, element);
    writeText("Paused", element);
  };
  write();
  expect(records()).toBeGreaterThan(0);
  expect(element.outerHTML).toBe(
    '<div aria-label="Pause" data-state="idle" hidden="">Paused</div>',
  );
  write();
  expect(records()).toBe(0);
});

it("removes an attribute given undefined, and nothing where there is none", () => {
  const { element, records } = watched();
  writeAttribute("aria-label", undefined, element);
  expect(records()).toBe(0);
  writeAttribute("aria-label", "", element);
  expect(element.getAttribute("aria-label")).toBe("");
  writeAttribute("aria-label", undefined, element);
  expect(element.hasAttribute("aria-label")).toBe(false);
});

it("replaces child elements whose joined text equals the new text", () => {
  const { element } = watched();
  element.innerHTML = "<span>a</span><span>b</span>";
  writeText("ab", element);
  expect(element.innerHTML).toBe("ab");
});
