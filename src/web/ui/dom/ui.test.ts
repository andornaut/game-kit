import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { BUTTON_GAP, SMALL_BUTTON_GAP, STACK_BUTTON_GAP } from "../../../ui/actions/spacing.ts";
import { GRAPHICS_STATUS_CLASSES } from "./graphicsStatus.ts";
import { PENDING_ATTRIBUTE } from "./imageReady.ts";
import { REFUSAL_ATTRIBUTES, REFUSAL_SHAKE_MS } from "./refusalCue.ts";
import { units, VIEW_PROPERTIES } from "./viewUnits.ts";

// ui.css reads the names the modules write.
describe("ui.css", () => {
  const css = readFileSync(join(import.meta.dirname, "ui.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

  it.each([REFUSAL_SHAKE_MS, ...Object.values(VIEW_PROPERTIES)])("reads %s", (name) => {
    expect(css).toContain(`var(${name}`);
  });

  it.each<[string, number]>([
    ["--ui-button-gap", BUTTON_GAP],
    ["--ui-small-button-gap", SMALL_BUTTON_GAP],
    ["--ui-stack-button-gap", STACK_BUTTON_GAP],
  ])("sets %s on the layer to %s base px", (name, gap) => {
    const layer = /\.ui-layer\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(new RegExp(`${name}:\\s*([^;]+);`).exec(layer)?.[1]).toBe(units(gap));
    expect(css.split(`${name}:`)).toHaveLength(2);
  });

  it.each(["copy", "row", "status"] as const)("styles the graphics status %s class", (part) => {
    expect(css).toContain(`.${GRAPHICS_STATUS_CLASSES[part]}`);
  });

  it("hides a pending layer and everything in it", () => {
    expect(css).toContain(
      `[${PENDING_ATTRIBUTE}],\n[${PENDING_ATTRIBUTE}] * {\n  visibility: hidden !important;`,
    );
  });

  it("hides .ui-visually-hidden visually at zero specificity", () => {
    const rule = /:where\(\.ui-visually-hidden\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(
      rule
        .split(";")
        .map((declaration) => declaration.trim())
        .filter((declaration) => declaration !== ""),
    ).toEqual([
      "position: absolute",
      "width: 1px",
      "height: 1px",
      "overflow: hidden",
      "clip-path: inset(50%)",
      "white-space: nowrap",
    ]);
    expect(css.split(".ui-visually-hidden")).toHaveLength(2);
  });

  it.each([REFUSAL_ATTRIBUTES.red, REFUSAL_ATTRIBUTES.label])("styles [%s]", (name) => {
    expect(css).toContain(`[${name}`);
  });

  // A control outside the layer, such as a pager on a page, has no --ui-unit: the shake takes
  // the default unit of 1 rather than dropping its translate.
  it("shakes at the default unit where none is set", () => {
    const shakes = [...css.matchAll(/translate: ([^;]+);/g)].map((match) => match[1]);
    expect(shakes).toEqual([
      "calc(var(--ui-unit, 1) * var(--ui-refusal-shake) * -1px) 0",
      "calc(var(--ui-unit, 1) * var(--ui-refusal-shake) * 1px) 0",
    ]);
  });

  it.each(["left", "right", "out", "back"])("styles the %s shake stroke", (stroke) => {
    expect(css).toContain(`[${REFUSAL_ATTRIBUTES.shake}="${stroke}"]`);
  });
});
