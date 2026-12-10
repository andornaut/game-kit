// The UI theme's data: role-named colour slots and text roles a game fills from its own palette
// and type scale. The kit's stylesheets read only these slots, never a game's colour. uiTheme.css
// in web/ui/dom consumes them.

import { cssHex } from "../colour.ts";

// Colour slots by role. Button slots cover each face state; press and selection change only the
// fill and text colour, and keyboard focus adds the focus ring (focusRing) to its fill.
export const UI_COLOUR_ROLES = [
  "accent",
  "buttonDisabledFace",
  "buttonDisabledText",
  "buttonFace",
  "buttonFocusFace",
  "buttonFocusText",
  "buttonPressedFace",
  "buttonPressedText",
  "buttonPrimaryFace",
  "buttonPrimaryText",
  "buttonSelectedFace",
  "buttonSelectedText",
  "buttonText",
  "cardFace",
  "focusRing",
  "frame",
  "textPrimary",
  "textSecondary",
] as const;

export type UiColourRole = (typeof UI_COLOUR_ROLES)[number];

// 0xRRGGBB, or "#rrggbb" or "#rrggbbaa".
export type UiColour = number | string;

export type UiColours = Readonly<Partial<Record<UiColourRole, UiColour>>>;

// Text roles: heading and body take the primary text colour, supporting the secondary, and label
// inherits its control's text colour.
export const TEXT_ROLES = ["body", "heading", "label", "supporting"] as const;

export type TextRole = (typeof TEXT_ROLES)[number];

// Lengths in base px.
export interface TextStyle {
  readonly lineHeight: number;
  readonly size: number;
  readonly weight: number;
}

export type TextRoles = Readonly<Partial<Record<TextRole, TextStyle>>>;

// The attribute, on the theme root or any nearer ancestor, that opts its controls into the focus
// fill: keyboard focus then also fills a face from the focus slots, unless it is pressed. Without
// it focus shows only as the focus ring.
export const FOCUS_FILL_ATTRIBUTE = "data-ui-focus-fill";

// The attribute, on any ancestor of a control such as a scroller that clips its overflow, that
// draws the focus ring's bands inside the control's edge instead of outside it, so the clip never
// cuts them.
export const FOCUS_RING_INSET_ATTRIBUTE = "data-ui-focus-ring-inset";

// The keyboard focus ring every kit control draws on :focus-visible, and only then: up to
// FOCUS_RING_BANDS bands outside the control's edge, from the edge out, each a colour and a width
// in base px at --ui-unit, following the control's border radius and taking no layout space. The
// first band defaults to FOCUS_RING_WIDTH in the focusRing slot, else textPrimary (the text colour
// of the surface the control sits on, so it reads on dark and light faces alike), else Highlight;
// the others to none. Forced colours draw the whole depth in Highlight. A host with a border of
// its own starts the ring outside it with --ui-focus-ring-edge, or with --ui-focus-ring-edge-top,
// -right, -bottom and -left, each defaulting to it, where the border's width differs by side.
export const FOCUS_RING_BANDS = 3;
export const FOCUS_RING_WIDTH = 2;

export interface FocusRingBand {
  readonly colour: UiColour;
  readonly width: number;
}

// The custom properties of focus ring band index (1 to FOCUS_RING_BANDS).
export function focusRingProperty(field: "colour" | "width", index: number): string {
  if (!Number.isInteger(index) || index < 1 || index > FOCUS_RING_BANDS) {
    throw new RangeError(`A focus ring band is 1 to ${FOCUS_RING_BANDS}`);
  }
  return `--ui-focus-ring-${index}-${field}`;
}

// The opt-in class that resets a native button's user-agent styling with zero specificity.
export const BUTTON_RESET_CLASS = "ui-button-reset";

// The opt-in classes of buttonFrame.css: a nine-slice frame of any size that follows its button's
// state, and content that moves with the frame's lip.
export const BUTTON_FRAME_CLASS = "ui-button-frame";
export const BUTTON_FRAME_CONTENT_CLASS = "ui-button-frame-content";

const HEX = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/i;

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

// The custom property that holds a colour slot, such as --ui-colour-card-face.
export function colourProperty(role: UiColourRole): string {
  if (!UI_COLOUR_ROLES.includes(role)) {
    throw new RangeError(`Unknown colour role: ${role}`);
  }
  return `--ui-colour-${kebab(role)}`;
}

// The class that applies a text role, such as ui-text-heading.
export function textRoleClass(role: TextRole): string {
  if (!TEXT_ROLES.includes(role)) {
    throw new RangeError(`Unknown text role: ${role}`);
  }
  return `ui-text-${role}`;
}

// A UI colour as CSS text, lower-case #rrggbb or #rrggbbaa. Throws RangeError, naming the value
// name, on a malformed colour.
export function uiColourValue(name: string, colour: UiColour): string {
  if (typeof colour === "number") {
    if (!Number.isInteger(colour) || colour < 0 || colour > 0xffffff) {
      throw new RangeError(`${name} must be 0xRRGGBB`);
    }
    return cssHex(colour);
  }
  if (!HEX.test(colour)) {
    throw new RangeError(`${name} must be #rrggbb or #rrggbbaa`);
  }
  return colour.toLowerCase();
}

// Each given slot's custom property and CSS colour. Throws, before returning any, on an unknown
// role or a malformed colour.
export function colourProperties(colours: UiColours): Record<string, string> {
  return Object.fromEntries(
    Object.entries(colours).map(([role, colour]) => [
      colourProperty(role as UiColourRole),
      uiColourValue(role, colour),
    ]),
  );
}

const focusRingWidth = (index: number) =>
  `var(${focusRingProperty("width", index)}, ${index === 1 ? FOCUS_RING_WIDTH : 0})`;
const focusRingLength = (bands: number) => {
  const widths = Array.from({ length: bands }, (_, index) => focusRingWidth(index + 1));
  const sum = bands === 1 ? widths[0] : `(${widths.join(" + ")})`;
  return `calc(${sum} * var(--ui-unit, 1) * 1px)`;
};

// The focus ring as CSS box-shadow text: each band a spread shadow from the control's edge out,
// the first band in colour where no band colour is set. The kit stylesheets draw it on a
// pseudo-element over the control's box, so it adds to the control's own shadows.
export function focusRingShadow(colour: string): string {
  return Array.from({ length: FOCUS_RING_BANDS }, (_, index) => {
    const band = index + 1;
    const fallback = band === 1 ? colour : "transparent";
    return `0 0 0 ${focusRingLength(band)} var(${focusRingProperty("colour", band)}, ${fallback})`;
  }).join(", ");
}

// The focus ring's whole depth as a CSS length, for an outline in forced colours.
export function focusRingDepth(): string {
  return focusRingLength(FOCUS_RING_BANDS);
}

// Every focus ring band's colour and width properties, bands from the control's edge out; bands
// past the given ones get width 0. Throws, before returning any, on no bands, more than
// FOCUS_RING_BANDS, a width that is not finite and positive, or a malformed colour.
export function focusRingProperties(
  bands: readonly FocusRingBand[],
): Record<string, number | string> {
  if (bands.length === 0 || bands.length > FOCUS_RING_BANDS) {
    throw new RangeError(`A focus ring has 1 to ${FOCUS_RING_BANDS} bands`);
  }
  const properties: Record<string, number | string> = {};
  for (let index = 1; index <= FOCUS_RING_BANDS; index += 1) {
    const band = bands[index - 1];
    if (band !== undefined && (!Number.isFinite(band.width) || band.width <= 0)) {
      throw new RangeError("A focus ring band's width must be finite and positive");
    }
    properties[focusRingProperty("colour", index)] =
      band === undefined ? "transparent" : uiColourValue("focusRing", band.colour);
    properties[focusRingProperty("width", index)] = band?.width ?? 0;
  }
  return properties;
}

// Each given role's size, line height and weight properties, such as --ui-text-heading-size, as
// unitless numbers. Throws on an unknown role, a nonpositive length or a weight outside 1 to 1000.
export function textRoleProperties(roles: TextRoles): Record<string, number> {
  const properties: Record<string, number> = {};
  for (const [role, style] of Object.entries(roles)) {
    const name = textRoleClass(role as TextRole).replace(/^ui-/, "--ui-");
    for (const [field, value] of [
      ["size", style.size],
      ["line-height", style.lineHeight],
    ] as const) {
      if (!Number.isFinite(value) || value <= 0) {
        throw new RangeError(`${role} ${field} must be finite and positive`);
      }
      properties[`${name}-${field}`] = value;
    }
    if (!Number.isInteger(style.weight) || style.weight < 1 || style.weight > 1000) {
      throw new RangeError(`${role} weight must be a whole number from 1 to 1000`);
    }
    properties[`${name}-weight`] = style.weight;
  }
  return properties;
}

// A game's own text roles beyond the kit's four, by lower camelCase name, such as dialogueName.
// Each takes the same size, line height and weight as a kit role and inherits its colour.
export type GameTextRoles = Readonly<Record<string, TextStyle>>;

// The class that applies a game text role: it reads the role's lengths through the --ui-text-size,
// --ui-text-line-height and --ui-text-weight references the element holds (gameTextRoleReferences).
export const GAME_TEXT_ROLE_CLASS = "ui-text-role";

const GAME_ROLE_NAME = /^[a-z][A-Za-z0-9]*$/;

// The custom property prefix of a game text role, such as --ui-text-dialogue-name. Throws on a
// name that is not lower camelCase or that is one of the kit's four roles.
function gameRolePrefix(role: string): string {
  if (!GAME_ROLE_NAME.test(role) || (TEXT_ROLES as readonly string[]).includes(role)) {
    throw new RangeError(`A game text role needs its own lower camelCase name: ${role}`);
  }
  return `--ui-text-${kebab(role)}`;
}

// Each game role's size, line height and weight properties, such as --ui-text-dialogue-name-size,
// as unitless numbers. Throws as textRoleProperties does, or on a name gameRolePrefix refuses.
export function gameTextRoleProperties(roles: GameTextRoles): Record<string, number> {
  const properties: Record<string, number> = {};
  for (const [role, style] of Object.entries(roles)) {
    const prefix = gameRolePrefix(role);
    const checked = textRoleProperties({ body: style });
    for (const field of ["size", "line-height", "weight"]) {
      properties[`${prefix}-${field}`] = checked[`--ui-text-body-${field}`]!;
    }
  }
  return properties;
}

// The properties an element of a game text role holds: references to the role's lengths, which
// the theme root holds, so a change to the role reaches every element of it.
export function gameTextRoleReferences(role: string): Record<string, string> {
  const prefix = gameRolePrefix(role);
  return Object.fromEntries(
    ["size", "line-height", "weight"].map((field) => [
      `--ui-text-${field}`,
      `var(${prefix}-${field})`,
    ]),
  );
}
