import { describe, expect, it } from "vitest";

import {
  colourProperties,
  colourProperty,
  focusRingDepth,
  focusRingProperties,
  focusRingProperty,
  focusRingShadow,
  gameTextRoleProperties,
  gameTextRoleReferences,
  TEXT_ROLES,
  textRoleClass,
  textRoleProperties,
  UI_COLOUR_ROLES,
  type UiColourRole,
} from "./uiTheme.ts";

describe("colour slots", () => {
  it("names each role's custom property", () => {
    expect(colourProperty("cardFace")).toBe("--ui-colour-card-face");
    expect(colourProperty("buttonPressedFace")).toBe("--ui-colour-button-pressed-face");
    expect(new Set(UI_COLOUR_ROLES.map(colourProperty)).size).toBe(UI_COLOUR_ROLES.length);
    expect(() => colourProperty("ink" as UiColourRole)).toThrow(RangeError);
  });

  it("writes numbers and hex strings as CSS colours", () => {
    expect(
      colourProperties({ accent: "#FEAE34", buttonFace: 0x3b3850, frame: "#101926b3" }),
    ).toEqual({
      "--ui-colour-accent": "#feae34",
      "--ui-colour-button-face": "#3b3850",
      "--ui-colour-frame": "#101926b3",
    });
    expect(colourProperties({ cardFace: 0 })).toEqual({ "--ui-colour-card-face": "#000000" });
  });

  it.each<[string, Record<string, unknown>]>([
    ["an unknown role", { ink: 0 }],
    ["a CSS expression", { accent: "#123456; color: red" }],
    ["a number out of range", { accent: 0x1000000 }],
    ["a fractional number", { accent: 1.5 }],
  ])("refuses %s", (_name, colours) => {
    expect(() => colourProperties(colours as never)).toThrow(RangeError);
  });
});

describe("text roles", () => {
  it("names each role's class", () => {
    expect(TEXT_ROLES.map(textRoleClass)).toEqual([
      "ui-text-body",
      "ui-text-heading",
      "ui-text-label",
      "ui-text-supporting",
    ]);
  });

  it("writes size, line height and weight in base px", () => {
    expect(textRoleProperties({ heading: { lineHeight: 28, size: 22, weight: 700 } })).toEqual({
      "--ui-text-heading-line-height": 28,
      "--ui-text-heading-size": 22,
      "--ui-text-heading-weight": 700,
    });
  });

  it.each([
    { lineHeight: 0, size: 12, weight: 400 },
    { lineHeight: 16, size: Number.NaN, weight: 400 },
    { lineHeight: 16, size: 12, weight: 0 },
    { lineHeight: 16, size: 12, weight: 450.5 },
  ])("refuses %o", (style) => {
    expect(() => textRoleProperties({ body: style })).toThrow(RangeError);
  });
});

describe("game text roles", () => {
  it("writes each role's lengths under its kebab-case name", () => {
    expect(
      gameTextRoleProperties({ dialogueName: { lineHeight: 18, size: 14, weight: 700 } }),
    ).toEqual({
      "--ui-text-dialogue-name-line-height": 18,
      "--ui-text-dialogue-name-size": 14,
      "--ui-text-dialogue-name-weight": 700,
    });
  });

  it("refers an element to its role's lengths", () => {
    expect(gameTextRoleReferences("stageNumber")).toEqual({
      "--ui-text-line-height": "var(--ui-text-stage-number-line-height)",
      "--ui-text-size": "var(--ui-text-stage-number-size)",
      "--ui-text-weight": "var(--ui-text-stage-number-weight)",
    });
  });

  it.each(["heading", "Dialogue", "dialogue-name"])("refuses the name %j", (name) => {
    const style = { lineHeight: 16, size: 12, weight: 400 };
    expect(() => gameTextRoleProperties({ [name]: style })).toThrow(RangeError);
    expect(() => gameTextRoleReferences(name)).toThrow(RangeError);
  });

  it("names the game role in a refused style", () => {
    expect(() =>
      gameTextRoleProperties({ zone: { lineHeight: 0, size: 12, weight: 400 } }),
    ).toThrow("zone line-height must be finite and positive");
    expect(() => gameTextRoleProperties({ zone: { lineHeight: 16, size: 12, weight: 0 } })).toThrow(
      "zone weight must be a whole number from 1 to 1000",
    );
  });
});

describe("focus ring", () => {
  it("names three bands and writes the given ones from the edge out, the rest at width 0", () => {
    expect(focusRingProperty("colour", 1)).toBe("--ui-focus-ring-1-colour");
    expect(() => focusRingProperty("width", 4)).toThrow(RangeError);
    expect(
      focusRingProperties([
        { colour: 0x101010, width: 1 },
        { colour: "#EAD4AA", width: 2 },
      ]),
    ).toEqual({
      "--ui-focus-ring-1-colour": "#101010",
      "--ui-focus-ring-1-width": 1,
      "--ui-focus-ring-2-colour": "#ead4aa",
      "--ui-focus-ring-2-width": 2,
      "--ui-focus-ring-3-colour": "transparent",
      "--ui-focus-ring-3-width": 0,
    });
    const band = { colour: 0, width: 1 };
    expect(() => focusRingProperties([band, band, band, band])).toThrow(RangeError);
    expect(() => focusRingProperties([{ colour: "red", width: 1 }])).toThrow(RangeError);
    expect(() => focusRingProperties([{ colour: 0, width: Number.NaN }])).toThrow(RangeError);
  });

  it("spreads each band to the sum of its width and those inside it, at --ui-unit", () => {
    const shadows = focusRingShadow("Highlight").split(/, (?=0 0 0)/);
    expect(shadows).toHaveLength(3);
    expect(shadows[0]).toBe(
      "0 0 0 calc(var(--ui-focus-ring-1-width, 2) * var(--ui-unit, 1) * 1px) var(--ui-focus-ring-1-colour, Highlight)",
    );
    expect(shadows[2]).toContain(focusRingDepth());
    expect(shadows[2]).toContain("var(--ui-focus-ring-3-colour, transparent)");
  });
});
