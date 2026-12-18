import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { focusRingDepth, focusRingShadow } from "../../../ui/uiTheme.ts";

const EDGES = ["top", "right", "bottom", "left"] as const;

// The crash screen turns with a page frame inside <body>, so it keeps clear of the frame's own
// safe areas: each side's padding reads that side's --inset-* property, and the screen's inset
// where no frame stylesheet sets it.
describe("crash.css", () => {
  const css = readFileSync(join(import.meta.dirname, "crash.css"), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ");
  // Without the line breaks a formatter puts inside long var() and calc() expressions.
  const flat = css.replace(/\(\s+/g, "(").replace(/\s+\)/g, ")");

  it.each(EDGES)("pads the %s with the frame's inset", (edge) => {
    expect(css).toContain(`var(--inset-${edge}, env(safe-area-inset-${edge}, 0px))`);
  });

  it("reads all four insets in every block that reads any", () => {
    const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
      body: body ?? "",
      selector: (selector ?? "").trim(),
    }));
    const insetBlocks = blocks.filter(({ body }) => body.includes("--inset-"));
    expect(insetBlocks.map(({ selector }) => selector)).toEqual([".crash"]);
    for (const { body, selector } of insetBlocks) {
      expect(
        EDGES.filter((edge) => !body.includes(`--inset-${edge}`)),
        selector,
      ).toEqual([]);
    }
  });

  // Each uiTheme role and slot falls back to the screen's own value, so a page that sets none keeps
  // its look.
  it.each([
    ["heading", "22px", "1.25"],
    ["body", "16px", "1.5"],
    ["supporting", "12px", "1.4"],
  ])("takes the %s role with its own default", (role, size, lineHeight) => {
    expect(css).toContain(`var(--crash-${role}-size, ${size})`);
    expect(css).toContain(`var(--crash-${role}-line-height, ${lineHeight})`);
  });

  it.each(["heading", "body", "label", "supporting"])(
    "scales the %s role by the inherited unit",
    (role) => {
      for (const field of ["size", "line-height"]) {
        expect(flat).toContain(
          `--crash-${role}-${field}: calc(var(--ui-text-${role}-${field}) * var(--ui-unit, 1) * 1px)`,
        );
      }
    },
  );

  it.each([
    "var(--ui-colour-frame, var(--crash-text))",
    "var(--ui-colour-card-face, transparent)",
    "var(--ui-colour-button-face, var(--crash-button-face))",
    "var(--ui-colour-button-text, var(--crash-background))",
    "var(--ui-colour-button-pressed-face, var(--crash-action-face))",
    "var(--ui-colour-button-primary-face, var(--ui-colour-button-face, var(--crash-button-face)))",
  ])("falls back from the slot in %s", (declaration) => {
    expect(flat).toContain(declaration);
  });

  // The details' text and face are one pair of slots, the panel body's, so a theme whose text
  // slot is the ink colour never draws the stack in ink on the ink backdrop.
  it("pairs the stack's text and face as the panel's body", () => {
    const stack = /\.crash-stack \{([^{}]*)\}/.exec(flat)?.[1] ?? "";
    expect(stack).toContain("background: var(--ui-colour-card-face, var(--crash-ink));");
    expect(stack).toContain("color: var(--ui-colour-text-primary, var(--crash-text));");
    expect(stack).not.toMatch(/background: var\(--crash-ink\)/);
  });

  // A button shows a press only through the shared press paint, in normal and forced colours.
  it("draws button presses from data-ui-pressed and never from :active", () => {
    // Each compound selector on a crash button, with its pseudo-class arguments.
    const compounds: string[] = [];
    for (const { index } of flat.matchAll(/\.crash-button/g)) {
      let depth = 0;
      let end = index;
      while (end < flat.length && (depth > 0 || !/[\s,{)]/.test(flat[end]!))) {
        depth += flat[end] === "(" ? 1 : flat[end] === ")" ? -1 : 0;
        end += 1;
      }
      compounds.push(flat.slice(index, end));
    }
    expect(compounds).toContain(".crash-button[data-ui-pressed]");
    expect(compounds.filter((compound) => compound.includes(":active"))).toEqual([]);
    const faces = [...flat.matchAll(/\.crash-button\[data-ui-pressed\] \{([^{}]*)\}/g)].map(
      ([, body]) => body ?? "",
    );
    expect(faces).toHaveLength(2);
    expect(faces[0]).toContain("box-shadow: inset 0 4px 0 var(--crash-button-lip);");
    expect(faces[1]).toContain("background-color: ButtonText;");
  });

  // A key's focus on the scrolling details text rings it inside its edge; a pointer's draws none.
  it("rings a key's focus on the details text inside its edge", () => {
    const ring = /\.crash-stack:focus-visible \{([^{}]*)\}/.exec(flat)?.[1] ?? "";
    expect(ring).toContain(
      "outline-offset: calc(var(--crash-stack-focus-depth) * var(--ui-unit, 1) * -1px);",
    );
    expect(ring).toContain("var(--ui-colour-text-primary, var(--crash-text))");
    expect(flat).toMatch(/\.crash-stack:focus:not\(:focus-visible\) \{ outline: none; \}/);
  });

  // Keyboard focus rings the buttons and the summary row outside their edge, in the screen's text
  // colour where no theme sets one, and forced colours as a Highlight outline.
  it("rings keyboard focus without filling the face and rings no press", () => {
    const rings = [
      ...flat.matchAll(
        /\.crash-button:focus-visible::after, \.crash-details summary:focus-visible::after \{([^{}]*)\}/g,
      ),
    ].map(([, body]) => body ?? "");
    expect(rings).toHaveLength(2);
    const [ring, forced] = rings as [string, string];
    expect(ring).toContain(
      `box-shadow: ${focusRingShadow(
        "var(--ui-colour-focus-ring, var(--ui-colour-text-primary, var(--crash-text)))",
      )};`,
    );
    expect(ring).toContain(
      `inset: ${EDGES.map(
        (edge) => `calc(-1 * var(--ui-focus-ring-edge-${edge}, var(--ui-focus-ring-edge, 0px)))`,
      ).join(" ")};`,
    );
    expect(forced).toContain(`outline: ${focusRingDepth()} solid Highlight;`);
    expect(flat).toContain("--ui-focus-ring-edge: 3px;");
    for (const [, selector, body] of flat.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (/:focus-visible/.test(selector ?? "")) {
        expect(body).not.toContain("background-color:");
      }
      if (/:active|data-ui-pressed/.test(selector ?? "")) {
        expect(body).not.toMatch(/\boutline:(?! none)|--ui-focus-ring/);
      }
    }
  });
});
