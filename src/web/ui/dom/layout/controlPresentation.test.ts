// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import { createPageDivider, setPageDivider } from "./controlPresentation.ts";

describe("shared content chrome", () => {
  it("sets a single inherited divider token pair without changing content", () => {
    const root = document.createElement("section");
    root.textContent = "Content";
    const first = createPageDivider(document);
    const second = createPageDivider(document);
    root.append(first, second);
    setPageDivider({ colour: 0x123, thickness: 1.5 }, root);
    expect(root.style.getPropertyValue("--ui-page-divider-colour")).toBe("#000123");
    expect(root.style.getPropertyValue("--ui-page-divider-thickness")).toBe("1.5");
    expect(root.textContent).toBe("Content");
    expect(first.tagName).toBe("HR");
    expect(first.className).toBe(second.className);
    expect(first.getAttribute("style")).toBeNull();
    expect(second.getAttribute("style")).toBeNull();
    const before = root.outerHTML;
    expect(() => setPageDivider({ colour: 0x1000000, thickness: 2 }, root)).toThrow();
    expect(root.outerHTML).toBe(before);
  });

  it("opts into the same clearance for horizontal and vertical dividers", () => {
    const down = createPageDivider(document, { clearance: true });
    const across = createPageDivider(document, { clearance: true, orientation: "vertical" });
    for (const rule of [down, across]) {
      expect(rule.hasAttribute("data-ui-page-divider-clearance")).toBe(true);
      expect(rule.style.getPropertyValue("--ui-page-divider-clearance")).toBe("12");
    }
    expect(down.getAttribute("aria-orientation")).toBeNull();
    expect(across.getAttribute("aria-orientation")).toBe("vertical");
  });
});
