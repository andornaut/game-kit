import type { Point } from "../../../../rect.ts";
import type { ActionProjection } from "../../../../ui/actions/actionGroup.ts";
import type { ButtonRole } from "../../../../ui/actions/buttonLayout.ts";
import {
  type FormRowLayout,
  type FormRowPaintedBounds,
  formRowPresentation,
  type FormRowsGeometry,
  formRowsGeometry,
} from "../../../../ui/layout/formRow.ts";
import { textRoleClass } from "../../../../ui/uiTheme.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { REFUSAL_ATTRIBUTES } from "../refusalCue.ts";
import { type ButtonOptions, type ButtonState, type ButtonView, createButton } from "./button.ts";
import { placedBoxes, placedDividers, rowHooks } from "./placedRows.ts";
import { switchStatusCanvas, type SwitchStatusCanvasOptions } from "./switchStatusCanvas.ts";

export type { SwitchStatusCanvasOptions } from "./switchStatusCanvas.ts";

// The HTML form rows (formRow.css): a list element whose grid columns its rows share, and rows
// that are each one standard button (button.ts), so the whole row is the press target with the
// kit's hold, availability and refusal paths. A row holds an optional icon (one state-free frame
// of the game's art), its label and optional note, and a trailing value stack: a switch (the
// game's two ui-switch frames as --ui-switch-on-image and --ui-switch-off-image) over its state
// word, or a value. A switch row is role switch with aria-checked; the stack is decorative and
// the label is the row's name. Rows take the theme's button state slots with a clear idle face,
// the keyboard focus ring and no press dip unless the row sets pressDip, which moves its art
// down while pressed and never while disabled. A one-action row hosts one standard button face
// (the label, and the icon before it) centred in the whole row, padding included; the row stays
// the button and its whole press target, and the face dips by the theme's --ui-button-press-dip,
// as a standard button's does.
// A placed list (place) writes every track and part in whole CSS px from the game's projected
// edges instead, so pixel art lands on the game's grid, and with artPixel keeps art at its size.

export const FORM_ROWS_CLASS = "ui-form-rows";
export const FORM_ROW_CLASS = "ui-form-row";
export const FORM_ROW_ICON_CLASS = "ui-form-row-icon";
export const FORM_ROW_TEXT_CLASS = "ui-form-row-text";
export const FORM_ROW_LABEL_CLASS = "ui-form-row-label";
export const FORM_ROW_NOTE_CLASS = "ui-form-row-note";
export const FORM_ROW_NOTE_LINE_CLASS = "ui-form-row-note-line";
export const FORM_ROW_VALUE_CLASS = "ui-form-row-value";
export const FORM_ROW_STATE_CLASS = "ui-form-row-state";
export const SWITCH_CLASS = "ui-switch";
export const SWITCH_GLYPH_CLASS = "ui-switch-glyph";
export const SWITCH_GLYPH_ATTRIBUTE = "data-ui-switch-glyph";
export const FORM_ROW_FACE_CLASS = "ui-form-row-face";
const FORM_ROWS_DIVIDERS_ATTRIBUTE = "data-ui-form-dividers";
const FORM_ROWS_ICON_TEXT_GAP_ATTRIBUTE = "data-ui-form-icon-text-gap";
const FORM_ROWS_SPACING_ATTRIBUTE = "data-ui-form-spacing";
const FORM_ROWS_FLOW_VALUE_CENTER_ATTRIBUTE = "data-ui-form-flow-value-center";
export const FORM_ROWS_PROJECTED_ATTRIBUTE = "data-ui-form-projected";
const FORM_ROW_MEASURED_VALUE_ATTRIBUTE = "data-ui-form-measured-value";
export const FORM_ROW_ACTION_ATTRIBUTE = "data-ui-form-action";
export const FORM_ROW_PRESS_DIP_ATTRIBUTE = "data-ui-form-press-dip";

// Where a placed list is: its width and corner in the game's units, the projection to the
// caller's CSS px, as for arrangeActions, and artPixel, the whole CSS px of one art pixel, which
// keeps the icons, switches and slider art at their art size from their projected corners. The
// list element's corner is at the projected origin.
export interface DomFormRowsContext {
  // Measured value stacks can pass fractional vertical edges. Output remains whole pixels.
  readonly project: ActionProjection;
  readonly width: number;
  readonly origin?: Point;
  readonly artPixel?: number;
}

// A row to place: the list's own kit row, the gap above it from the previous shown row in whole
// units, the layout's gap by default, and its height in whole units, by default a slider's
// layout.height or the layout's height.
export interface PlacedFormRowEntry {
  readonly element: HTMLElement;
  readonly gap?: number;
  readonly height?: number;
  readonly painted?: FormRowPaintedBounds;
  readonly valueHeight?: number;
  // This row's value stack offset (FormRowsRow.valueOffset), in place of the row's own.
  readonly valueOffset?: number;
}

export interface FormRowsView {
  readonly element: HTMLElement;
  // Applies layout to the list, and on a placed list places it again. Throws, before any change,
  // on an invalid layout.
  setLayout(layout: FormRowLayout): void;
  // Places the list on the game's grid (formRowsGeometry): rows, the list's own kit rows
  // (createFormRow, createSlider) in its order, each its own height (the entry's, a slider's or the
  // layout's), the shown ones each its gap below the one before (the layout's gap by default);
  // every track and part in whole CSS px from the projected edges. The layout needs value.track
  // and a slider row its layout's line. Place again after rows show, hide or change their layout,
  // and after the projection changes. Returns the projected layout and units, the layout before
  // projection, for the game's own ink. Throws RangeError before any change.
  place(
    context: DomFormRowsContext,
    rows: readonly PlacedFormRowEntry[],
  ): { readonly placed: FormRowsGeometry; readonly units: FormRowsGeometry };
}

export function createFormRows(
  document: Document,
  layout: FormRowLayout,
  options: { readonly className?: string } = {},
): FormRowsView {
  const element = document.createElement("div");
  element.className = `${options.className ?? ""} ${FORM_ROWS_CLASS}`.trim();
  let written: readonly string[] = [];
  let dividers: readonly HTMLElement[] = [];
  let current = layout;
  let placement: { context: DomFormRowsContext; rows: readonly PlacedFormRowEntry[] } | undefined;
  const placeRows = (
    next: FormRowLayout,
    context: DomFormRowsContext,
    rows: readonly PlacedFormRowEntry[],
  ) => {
    for (const row of rows) {
      if (row.element.parentElement !== element || !rowHooks.has(row.element)) {
        throw new RangeError("Placed rows must be the list's own kit rows");
      }
    }
    const shown = rows.filter((row) => row.element.hidden === false);
    const { artPixel, project } = context;
    const base = {
      ...(context.origin === undefined ? {} : { origin: context.origin }),
      rows: shown.map((row) => ({
        ...rowHooks.get(row.element)!.entry(),
        ...(row.gap === undefined ? {} : { gap: row.gap }),
        ...(row.height === undefined ? {} : { height: row.height }),
        ...(row.painted === undefined ? {} : { painted: row.painted }),
        ...(row.valueHeight === undefined ? {} : { valueHeight: row.valueHeight }),
        ...(row.valueOffset === undefined ? {} : { valueOffset: row.valueOffset }),
      })),
      width: context.width,
    };
    const units = formRowsGeometry(next, base);
    const placed = formRowsGeometry(next, {
      ...base,
      ...(artPixel === undefined ? {} : { artPixel }),
      project,
    });
    // The columns follow the edges, not the art: an art-locked icon starts its column.
    const tracks = listTracks(
      artPixel === undefined ? placed : formRowsGeometry(next, { ...base, project }),
    );
    const writes = shown.map((row, i) => {
      const lane = units.rows[i]!.lane;
      return rowHooks.get(row.element)!.place({
        box: placed.rows[i]!.row,
        properties: rowLengths(next, project, placed.rows[i]!, units.rows[i]!),
        ...(lane === undefined
          ? {}
          : { lane: { ...(artPixel === undefined ? {} : { artPixel }), project, units: lane } }),
      });
    });
    const rules = placed.rows.map(({ dividerBefore }) => {
      if (dividerBefore === undefined) {
        return undefined;
      }
      const divider = document.createElement("span");
      divider.className = "ui-form-row-divider";
      divider.setAttribute("aria-hidden", "true");
      writeLayoutProperties(
        {
          "--ui-form-divider-height": dividerBefore.height,
          "--ui-form-divider-left": dividerBefore.x - placed.list.x,
          "--ui-form-divider-top": dividerBefore.y - placed.list.y,
          "--ui-form-divider-width": dividerBefore.width,
        },
        divider,
      );
      return divider;
    });
    return {
      result: { placed, units },
      write() {
        writeLayoutProperties(tracks, element);
        dividers.forEach((divider) => divider.remove());
        dividers = rules.filter((rule) => rule !== undefined);
        element.toggleAttribute(FORM_ROWS_DIVIDERS_ATTRIBUTE, dividers.length > 0);
        element.append(...dividers);
        element.setAttribute(FORM_ROWS_PROJECTED_ATTRIBUTE, "");
        for (const row of rows) {
          placedBoxes.delete(row.element);
          placedDividers.delete(row.element);
        }
        shown.forEach((row, i) => {
          if (!headings.has(row.element)) {
            placedBoxes.set(row.element, placed.rows[i]!.row);
          }
          const divider = rules[i];
          if (divider !== undefined) {
            placedDividers.set(row.element, divider);
          }
          row.element.toggleAttribute(
            FORM_ROW_MEASURED_VALUE_ATTRIBUTE,
            row.valueHeight !== undefined,
          );
          if (next.spacing === undefined) {
            row.element.style.removeProperty("--ui-form-label-gap");
          }
          writes[i]!();
        });
      },
    };
  };
  const setLayout = (next: FormRowLayout) => {
    const { attributes, properties } = formRowPresentation(next);
    const placing =
      placement === undefined ? undefined : placeRows(next, placement.context, placement.rows);
    for (const name of written) {
      if (!Object.hasOwn(properties, name)) {
        element.style.removeProperty(name);
      }
    }
    writeLayoutProperties(properties, element);
    written = Object.keys(properties);
    for (const [name, value] of Object.entries(attributes)) {
      element.setAttribute(name, value);
    }
    element.toggleAttribute(FORM_ROWS_SPACING_ATTRIBUTE, next.spacing !== undefined);
    element.toggleAttribute(
      FORM_ROWS_FLOW_VALUE_CENTER_ATTRIBUTE,
      next.value?.flowAlign === "center",
    );
    element.toggleAttribute(
      FORM_ROWS_ICON_TEXT_GAP_ATTRIBUTE,
      next.icon !== undefined && next.iconTextGap !== undefined,
    );
    current = next;
    placing?.write();
  };
  setLayout(layout);
  return {
    element,
    place(context, rows) {
      const placing = placeRows(current, context, rows);
      placement = { context, rows: [...rows] };
      placing.write();
      return placing.result;
    },
    setLayout,
  };
}

// The list's explicit tracks, in CSS px between projected edges: the columns with the padding,
// the icon slot's sides and the gaps as their own tracks, and each row's pitch to the next row.
function listTracks(placed: FormRowsGeometry): Record<string, string> {
  const first = placed.rows[0];
  if (first === undefined) {
    return { "--ui-form-columns": "none", "--ui-form-rows": "none" };
  }
  const { icon, label, row, slot, value } = first;
  const px = (length: number) => `${length}px`;
  const right = (rect: { width: number; x: number }) => rect.x + rect.width;
  const columns =
    icon === undefined || slot === undefined
      ? [px(label.x - row.x), "[label]"]
      : [
          px(slot.x - row.x),
          px(icon.x - slot.x),
          "[icon]",
          px(icon.width),
          px(label.x - right(icon)),
          "[label]",
        ];
  columns.push(
    px(label.width),
    px(value.x - right(label)),
    "[value]",
    px(value.width),
    px(right(row) - right(value)),
  );
  const rows = placed.rows.map((entry, i) => {
    const next = placed.rows[i + 1];
    const end = next?.row.y ?? placed.list.y + placed.list.height;
    return px(end - entry.row.y);
  });
  return { "--ui-form-columns": columns.join(" "), "--ui-form-rows": rows.join(" ") };
}

// A placed row's lengths in CSS px, each between projected edges, written on the row over the
// list's base px. Its padding across is in the list's tracks.
function rowLengths(
  layout: FormRowLayout,
  project: ActionProjection,
  placed: FormRowsGeometry["rows"][number],
  units: FormRowsGeometry["rows"][number],
): Record<string, number> {
  const { content, face, icon, line, row, stack, value } = placed;
  const bottom = (rect: { height: number; y: number }) => rect.y + rect.height;
  const valueRight = units.value.x + units.value.width;
  const pairGap = layout.spacing?.pairGap;
  const labelTop = units.label.y;
  const projectedPairGap = project.y(labelTop + (pairGap ?? 0)) - project.y(labelTop);
  const lengths: Record<string, number> = {
    "--ui-form-row-height": row.height,
    "--ui-form-row-padding-bottom": bottom(row) - bottom(content),
    "--ui-form-row-padding-left": 0,
    "--ui-form-row-padding-right": 0,
    "--ui-form-row-padding-top": content.y - row.y,
    "--ui-form-state-bearing":
      project.x(valueRight) - project.x(valueRight - (layout.value?.bearing ?? 0)),
    "--ui-form-switch-end": 0,
    "--ui-form-switch-start": 0,
    "--ui-form-value-gap": 0,
    "--ui-form-value-offset": stack.y - line.y,
    "--ui-switch-height": 0,
    "--ui-switch-width": 0,
  };
  if (pairGap !== undefined) {
    lengths["--ui-form-label-gap"] = projectedPairGap;
  }
  if (icon !== undefined) {
    lengths["--ui-form-icon-height"] = icon.height;
    lengths["--ui-form-icon-offset"] = icon.y - line.y;
    lengths["--ui-form-icon-size"] = icon.width;
  }
  if (placed.switch !== undefined && units.switch !== undefined) {
    const end = bottom(units.switch);
    lengths["--ui-form-switch-end"] =
      value.x + value.width - (placed.switch.x + placed.switch.width);
    lengths["--ui-form-switch-start"] = placed.switch.x - value.x;
    lengths["--ui-form-value-gap"] =
      pairGap === undefined
        ? project.y(end + (layout.value?.gap ?? 0)) - project.y(end)
        : projectedPairGap;
    lengths["--ui-switch-height"] = placed.switch.height;
    lengths["--ui-switch-width"] = placed.switch.width;
  }
  if (face !== undefined) {
    lengths["--ui-form-action-height"] = face.height;
    lengths["--ui-form-action-left"] = face.x - row.x;
    lengths["--ui-form-action-top"] = face.y - row.y;
    lengths["--ui-form-action-width"] = face.width;
  }
  if (placed.pressDip !== undefined) {
    lengths["--ui-form-row-press-dip"] = placed.pressDip;
  }
  if (placed.lane !== undefined) {
    lengths["--ui-slider-gap"] = placed.lane.y - bottom(line);
    lengths["--ui-slider-inset-left"] = placed.lane.x - row.x;
    lengths["--ui-slider-inset-right"] = row.x + row.width - (placed.lane.x + placed.lane.width);
    lengths["--ui-slider-line"] = line.height;
  }
  return lengths;
}

// A row's state: the button's availability and selection, whether a switch is on, and the
// visible value text (a switch's state word, such as On or Shown; a value row's value).
export interface FormRowState extends Omit<ButtonState, "toggled"> {
  readonly checked?: boolean;
  readonly value?: string;
}

export interface FormRowOptions extends Omit<ButtonOptions, "appearance" | "content" | "getState"> {
  // Player text: the row's name, and its note, read as its description: one string, or one
  // string per line, such as an item's level and the reason it is unavailable.
  readonly label: string;
  readonly note?: FormRowNote;
  // The game's decorative icon art, one state-free frame.
  readonly icon?: Element;
  // Makes the row a switch.
  readonly switch?: boolean;
  // A switch row's glyph in its track in place of the ui-switch art, such as createSwitchGlyph or
  // the game's own, holding a [data-ui-switch-state="off"] and a [data-ui-switch-state="on"]
  // part; the row shows the part for its state. Decorative. Switch rows only.
  readonly switchGlyph?: Element;
  // Opt in to a Canvas track and status, with native text as the layout and rendering fallback.
  readonly switchStatusCanvas?: SwitchStatusCanvasOptions;
  // Makes the row a one-action row: the label (and the icon before it) on one standard button
  // face of this whole-unit size, in the game's className and role, centred in the whole row, its
  // padding included. It takes no switch, note or value.
  readonly action?: {
    readonly size: { readonly height: number; readonly width: number };
    readonly className?: string;
    readonly role?: ButtonRole;
  };
  // Whole units the row's art (every child but a one-action row's face) moves down while it is
  // pressed and not disabled.
  readonly pressDip?: number;
  // Whole units from the first line's top to this row's value stack, in place of the layout's
  // value.offset, in a start-aligned list; a placed entry's valueOffset replaces it there.
  readonly valueOffset?: number;
  readonly getState?: (element: HTMLButtonElement) => FormRowState;
  readonly className?: string;
}

// Caller measurements in CSS px at the current text scale. A pair inset is the sum of
// the empty space below the first part's ink and above the second part's ink.
export interface FormRowInkSpacing {
  readonly labelNoteInsetPx?: number;
  readonly controlStateInsetPx?: number;
  // Position of the icon box from the top of the row's padded content.
  readonly iconTopPx?: number;
  // Block-axis shift of the icon and label/note together on a placed switch row.
  readonly leadingOffsetPx?: number;
}

export interface FormRowView {
  readonly element: HTMLButtonElement;
  readonly label: HTMLElement;
  readonly note: HTMLElement;
  readonly value: HTMLElement;
  readonly state: HTMLElement;
  // The switch track, on a switch row.
  readonly switch?: HTMLElement;
  // The face, on a one-action row.
  readonly face?: HTMLElement;
  // Repaint after the final game fit or a position-only, font or theme change.
  refreshSwitchStatusCanvas?(): boolean;
  setLabel(label: string): void;
  setNote(note: FormRowNote | undefined): void;
  // Corrects optical spacing inside a stack with explicit spacing. Omit to clear.
  setInkSpacing(spacing?: FormRowInkSpacing): void;
  refresh(): void;
  setPressed(pressed: boolean): void;
  holdAction: ButtonView["holdAction"];
  foregroundAction: ButtonView["foregroundAction"];
  dispose(): void;
}

export const FORM_HEADING_CLASS = "ui-form-heading";

// Section headings in form lists, which take no presses.
const headings = new WeakSet<HTMLElement>();

export interface FormHeadingOptions {
  // Player text: the section's name.
  readonly text: string;
  // The heading level. Default 3.
  readonly level?: 2 | 3 | 4 | 5 | 6;
  readonly className?: string;
}

export interface FormHeadingView {
  readonly element: HTMLHeadingElement;
  setText(text: string): void;
}

// A section heading in a form list: a heading element across every column, the list's gap above
// and below it as a row's, in the label text role. In a placed list it is a row of its entry's
// height (the layout's by default) that takes no presses. Throws RangeError on an unknown level.
export function createFormHeading(
  document: Document,
  options: FormHeadingOptions,
): FormHeadingView {
  const { level = 3 } = options;
  if (![2, 3, 4, 5, 6].includes(level)) {
    throw new RangeError("A form heading's level is 2 to 6");
  }
  const element = document.createElement(`h${level}`) as HTMLHeadingElement;
  element.className =
    `${options.className ?? ""} ${FORM_HEADING_CLASS} ${textRoleClass("label")}`.trim();
  element.textContent = options.text;
  headings.add(element);
  rowHooks.set(element, {
    entry: () => ({}),
    place: (placement) => () => writeLayoutProperties(placement.properties, element),
  });
  return {
    element,
    setText(text) {
      element.textContent = text;
    },
  };
}

// A note: one string, or its lines in order. Empty lines and an empty list show no note.
export type FormRowNote = string | readonly string[];

let rows = 0;

function span(document: Document, className: string): HTMLElement {
  const element = document.createElement("span");
  element.className = className;
  return element;
}

// The kit switch glyph in a 32 by 16 unit box: a rounded track with a round knob at its start when
// off and at its end when on, each state its own [data-ui-switch-state] part. formRow.css fills
// the track from --ui-switch-track (on: --ui-switch-track-on) and the knob from --ui-switch-knob.
const stockSwitchGlyphs = new WeakSet<Element>();

export function createSwitchGlyph(document: Document): SVGSVGElement {
  const svg = "http://www.w3.org/2000/svg";
  const node = (tag: string, attributes: Readonly<Record<string, string>>) => {
    const created = document.createElementNS(svg, tag);
    for (const [name, value] of Object.entries(attributes)) {
      created.setAttribute(name, value);
    }
    return created;
  };
  const glyph = node("svg", {
    "aria-hidden": "true",
    class: SWITCH_GLYPH_CLASS,
    focusable: "false",
    viewBox: "0 0 32 16",
  }) as SVGSVGElement;
  for (const [state, knob] of [
    ["off", "8"],
    ["on", "24"],
  ] as const) {
    const part = node("g", { "data-ui-switch-state": state });
    part.append(
      node("rect", { class: "ui-switch-glyph-track", height: "16", rx: "8", width: "32" }),
      node("circle", { class: "ui-switch-glyph-knob", cx: knob, cy: "8", r: "6" }),
    );
    glyph.append(part);
  }
  stockSwitchGlyphs.add(glyph);
  return glyph;
}

// A note's shown lines: a string's, or the nonempty strings of a list.
function noteLines(note: FormRowNote | undefined): readonly string[] {
  if (note === undefined) {
    return [];
  }
  return (typeof note === "string" ? [note] : note).filter((line) => line !== "");
}

// A whole number of units, at least 0. Throws RangeError otherwise.
function checkWhole(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a whole number of units, at least 0`);
  }
}

export function createFormRow(document: Document, options: FormRowOptions): FormRowView {
  const {
    action,
    className,
    getState,
    icon,
    label,
    note: noteText,
    pressDip,
    switchGlyph,
    switchStatusCanvas: canvasOptions,
    valueOffset,
    ...button
  } = options;
  if (switchGlyph !== undefined && options.switch !== true) {
    throw new RangeError("Only a switch row takes a switch glyph");
  }
  if (canvasOptions !== undefined && options.switch !== true) {
    throw new RangeError("Only a switch row takes a Canvas status");
  }
  if (pressDip !== undefined) {
    checkWhole("pressDip", pressDip);
  }
  if (valueOffset !== undefined) {
    checkWhole("valueOffset", valueOffset);
  }
  if (action !== undefined) {
    checkWhole("action.size.width", action.size.width);
    checkWhole("action.size.height", action.size.height);
    if (action.size.width < 1 || action.size.height < 1) {
      throw new RangeError("A one-action row's face must be at least 1 unit across and down");
    }
    if (options.switch === true || noteLines(noteText).length > 0) {
      throw new RangeError("A one-action row takes no switch or note");
    }
  }
  rows += 1;
  const id = `ui-form-row-${rows}`;
  const iconCell = icon === undefined ? undefined : span(document, FORM_ROW_ICON_CLASS);
  if (icon !== undefined) {
    icon.setAttribute("aria-hidden", "true");
    iconCell!.append(icon);
  }
  const text = span(document, FORM_ROW_TEXT_CLASS);
  const note = span(document, FORM_ROW_NOTE_CLASS);
  note.id = `${id}-note`;
  note.setAttribute("aria-hidden", "true");
  const value = span(document, FORM_ROW_VALUE_CLASS);
  const track = options.switch === true ? span(document, SWITCH_CLASS) : undefined;
  if (track !== undefined && switchGlyph !== undefined) {
    switchGlyph.setAttribute("aria-hidden", "true");
    track.setAttribute(SWITCH_GLYPH_ATTRIBUTE, "");
    track.append(switchGlyph);
  }
  const state = span(document, FORM_ROW_STATE_CLASS);
  state.id = `${id}-value`;
  state.setAttribute("aria-hidden", "true");
  state.setAttribute(REFUSAL_ATTRIBUTES.label, "");
  value.append(...(track === undefined ? [] : [track]), state);
  let noteShown = false;
  const describe = (element: HTMLElement, valueShown: boolean) => {
    const ids = [
      ...(noteShown ? [note.id] : []),
      ...(valueShown && track === undefined ? [state.id] : []),
    ];
    if (ids.length === 0) {
      element.removeAttribute("aria-describedby");
    } else {
      element.setAttribute("aria-describedby", ids.join(" "));
    }
  };
  let valueShown = false;
  const rowClass = `${className ?? ""} ${FORM_ROW_CLASS}`.trim();
  const view = createButton(document, {
    ...button,
    appearance:
      action === undefined
        ? { className: rowClass, layout: "caller" }
        : {
            className: rowClass,
            face: { className: `${action.className ?? ""} ${FORM_ROW_FACE_CLASS}`.trim() },
            layout: "caller",
            ...(action.role === undefined ? {} : { role: action.role }),
          },
    content: { kind: "text", label },
    getState: (element) => {
      const { checked, value: shown, ...rest } = getState?.(element) ?? {};
      if (track !== undefined) {
        element.setAttribute("role", "switch");
        element.setAttribute("aria-checked", String(checked === true));
      }
      if (state.textContent !== (shown ?? "")) {
        state.textContent = shown ?? "";
      }
      state.hidden = shown === undefined;
      valueShown = action === undefined && shown !== undefined;
      describe(element, valueShown);
      return rest;
    },
  });
  const labelSlot = view.face.firstElementChild as HTMLElement;
  const markLabel = () => {
    labelSlot.classList.remove("ui-control-label");
    labelSlot.classList.add(FORM_ROW_LABEL_CLASS);
    labelSlot.setAttribute(REFUSAL_ATTRIBUTES.label, "");
  };
  markLabel();
  if (action === undefined) {
    text.append(labelSlot, note);
    view.element.append(...(iconCell === undefined ? [] : [iconCell]), text, value);
  } else {
    view.element.setAttribute(FORM_ROW_ACTION_ATTRIBUTE, "");
    writeLayoutProperties(
      {
        "--ui-form-action-height": action.size.height,
        "--ui-form-action-width": action.size.width,
      },
      view.element,
    );
    if (iconCell !== undefined) {
      view.face.prepend(iconCell);
    }
  }
  if (pressDip !== undefined) {
    view.element.setAttribute(FORM_ROW_PRESS_DIP_ATTRIBUTE, "");
    writeLayoutProperties({ "--ui-form-row-press-dip": pressDip }, view.element);
  }
  if (valueOffset !== undefined) {
    writeLayoutProperties({ "--ui-form-value-offset": valueOffset }, view.element);
  }
  const setNote = (next: FormRowNote | undefined) => {
    const lines = noteLines(next);
    if (action !== undefined && lines.length > 0) {
      throw new RangeError("A one-action row takes no note");
    }
    noteShown = lines.length > 0;
    // One line is the note's text; more are a line each, read in order.
    if (typeof next === "string" || lines.length < 2) {
      note.textContent = lines[0] ?? "";
    } else {
      note.replaceChildren(
        ...lines.map((line) => {
          const element = span(document, FORM_ROW_NOTE_LINE_CLASS);
          element.textContent = line;
          return element;
        }),
      );
    }
    note.hidden = !noteShown;
    describe(view.element, valueShown);
  };
  setNote(noteText);
  const canvasStatus =
    canvasOptions === undefined || track === undefined
      ? undefined
      : switchStatusCanvas(
          canvasOptions,
          view.element,
          value,
          track,
          state,
          switchGlyph !== undefined && stockSwitchGlyphs.has(switchGlyph)
            ? (switchGlyph as SVGSVGElement)
            : undefined,
        );
  rowHooks.set(view.element, {
    entry: () => ({
      switch: track !== undefined,
      ...(action === undefined ? {} : { action: action.size }),
      ...(pressDip === undefined ? {} : { pressDip }),
      ...(valueOffset === undefined ? {} : { valueOffset }),
    }),
    place: (placement) => () => {
      writeLayoutProperties(placement.properties, view.element);
      canvasStatus?.schedule();
    },
  });
  return {
    dispose: () => {
      canvasStatus?.dispose();
      view.dispose();
    },
    element: view.element,
    foregroundAction: view.foregroundAction,
    holdAction: () => view.holdAction(),
    label: labelSlot,
    note,
    refresh: () => {
      view.refresh();
      canvasStatus?.schedule();
    },
    ...(canvasStatus === undefined ? {} : { refreshSwitchStatusCanvas: canvasStatus.refresh }),
    setInkSpacing(spacing) {
      const { controlStateInsetPx, iconTopPx, labelNoteInsetPx, leadingOffsetPx } = spacing ?? {};
      const properties = {
        ...(controlStateInsetPx === undefined
          ? {}
          : { "--ui-form-state-inset-px": controlStateInsetPx }),
        ...(iconTopPx === undefined ? {} : { "--ui-form-icon-top-px": iconTopPx }),
        ...(labelNoteInsetPx === undefined ? {} : { "--ui-form-note-inset-px": labelNoteInsetPx }),
        ...(leadingOffsetPx === undefined
          ? {}
          : { "--ui-form-leading-offset-px": leadingOffsetPx }),
      };
      writeLayoutProperties(properties, view.element);
      for (const property of [
        "--ui-form-icon-top-px",
        "--ui-form-leading-offset-px",
        "--ui-form-note-inset-px",
        "--ui-form-state-inset-px",
      ]) {
        if (!Object.hasOwn(properties, property)) {
          view.element.style.removeProperty(property);
        }
      }
      view.element.toggleAttribute("data-ui-form-icon-ink", iconTopPx !== undefined);
      view.element.toggleAttribute(
        "data-ui-form-leading-balance",
        leadingOffsetPx !== undefined && leadingOffsetPx !== 0,
      );
      canvasStatus?.schedule();
    },
    setLabel(next) {
      view.setContent({ kind: "text", label: next });
      markLabel();
    },
    setNote,
    setPressed: (pressed) => view.setPressed(pressed),
    state,
    ...(track === undefined ? {} : { switch: track }),
    ...(action === undefined ? {} : { face: view.face }),
    value,
  };
}
