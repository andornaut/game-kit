import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { BUTTON_GAP, SMALL_BUTTON_GAP, STACK_BUTTON_GAP } from "../../../ui/actions/spacing.ts";
import { FPS_READOUT_CLASS } from "./fpsReadout.ts";
import { GRAPHICS_STATUS_CLASSES } from "./graphicsStatus.ts";
import { PENDING_ATTRIBUTE } from "./imageReady.ts";
import { REFUSAL_ATTRIBUTES, REFUSAL_SHAKE_MS } from "./refusalCue.ts";
import { UI_UNIT, VIEW_PROPERTIES } from "./viewUnits.ts";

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
    expect(new RegExp(`${name}:\\s*([^;]+);`).exec(layer)?.[1]).toBe(
      `calc(var(${UI_UNIT}) * ${gap}px)`,
    );
    expect(css.split(`${name}:`)).toHaveLength(2);
  });

  // tests/e2e/safe-edges.ts checks the values under emulated insets.
  it("sets the edge offsets on the root from each frame inset, the sides the larger side's", () => {
    const root = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    const inset = (edge: string) => `var(--inset-${edge}, env(safe-area-inset-${edge}, 0px))`;
    const offset = (edge: string) =>
      new RegExp(`--ui-edge-offset-${edge}:\\s*([^;]+);`).exec(root)?.[1]?.replace(/\s+/g, " ");
    expect({
      bottom: offset("bottom"),
      left: offset("left"),
      right: offset("right"),
      top: offset("top"),
    }).toEqual({
      bottom: inset("bottom"),
      left: `max( ${inset("left")}, ${inset("right")} )`,
      right: "var(--ui-edge-offset-left)",
      top: inset("top"),
    });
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
    const shakes = [...css.matchAll(/translate: ([^;]*--ui-refusal-shake[^;]*);/g)].map(
      (match) => match[1],
    );
    expect(shakes).toEqual([
      "calc(var(--ui-unit, 1) * var(--ui-refusal-shake) * -1px) 0",
      "calc(var(--ui-unit, 1) * var(--ui-refusal-shake) * 1px) 0",
    ]);
  });

  it.each(["left", "right", "out", "back"])("styles the %s shake stroke", (stroke) => {
    expect(css).toContain(`[${REFUSAL_ATTRIBUTES.shake}="${stroke}"]`);
  });

  // tests/e2e/fps-readout.ts checks the drawn corner under emulated insets and a turned frame.
  it("fixes the FPS readout at the window's bottom-right, over every layer, taking no presses", () => {
    const rule = new RegExp(`\\.${FPS_READOUT_CLASS}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    const declarations = Object.fromEntries(
      rule
        .split(";")
        .map((declaration) => declaration.trim())
        .filter((declaration) => declaration !== "")
        .map((declaration) => declaration.split(/:\s*/, 2)),
    );
    expect(declarations).toMatchObject({
      background: "var(--ui-fps-readout-panel)",
      bottom: "calc(env(safe-area-inset-bottom, 0px) + 8px)",
      color: "var(--ui-fps-readout-text)",
      "font-family": "var(--ui-fps-readout-font-family)",
      "font-size": "calc(var(--ui-text-label-size) * 1px)",
      "font-weight": "var(--ui-text-label-weight)",
      "line-height": "calc(var(--ui-text-label-line-height) * 1px)",
      "pointer-events": "none",
      position: "fixed",
      right: "calc(env(safe-area-inset-right, 0px) + 8px)",
      "z-index": "2147483647",
    });
    expect(css.split(`.${FPS_READOUT_CLASS}`)).toHaveLength(2);
  });
});
