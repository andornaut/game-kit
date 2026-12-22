import type { Point, Rect } from "../../rect.ts";
import { ACTION_GAPS } from "../actions/actionGroup.ts";
import {
  type ActionProjection,
  checkArtPixel,
  IDENTITY_PROJECTION,
  projectArtRect,
  projectRect,
} from "../projection.ts";
import { checkOptionalWholeUnits } from "../wholeUnits.ts";

// Form rows: a list of labelled rows, each one whole press target with an optional icon, its label
// and note, and a trailing value stack (a switch over its state word, or a value). The list is a
// CSS grid whose columns every row shares, so the value column is as wide as the widest value
// stack without script measurement, and every label starts at the same x. Rows are the layout's
// spacing.rowGap apart, the action group's stacked standard gap by default. The game supplies the
// row's height, padding and column gap, the icon slot, the switch's art-locked size, the state
// word's placement and its own text; every length is a whole game unit (base px at --ui-unit).

// Row content alignment down the row: top-aligned with the given offsets, or centred.
type FormRowAlign = "center" | "start";

// The state word under the switch: centred under it, or its ink's right edge on the switch's right
// edge (the word's box moved right by its right side bearing).
type FormStatePlacement = "center" | "end";

interface FormRowSides {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

export interface FormRowSpacing {
  // Between adjacent painted bounds in placed rows, or row boxes without measurements.
  readonly rowGap: number;
  // Shared gap between the boxes in each label/note and control/state pair.
  readonly pairGap: number;
  // Decorative rule between placed rows only. Omit to leave dividers off.
  readonly dividerThickness?: number;
}

// Preferred spacing in logical units. A compact form may reduce rowGap for the whole stack.
export const FORM_ROW_SPACING = { pairGap: 8, rowGap: 25 } as const satisfies FormRowSpacing;

// Minimum width and height of a fitted form control in actual CSS pixels.
export const FORM_ROW_MIN_TARGET_CSS_PX = 24;

// Between the icon slot and the text column, in logical units.
export const FORM_ROW_ICON_TEXT_GAP = 8;

export interface FormRowLayout {
  // The row's least height; content can grow it.
  readonly height: number;
  // Between label and value, and between the icon slot and label unless overridden.
  readonly columnGap: number;
  readonly iconTextGap?: number;
  // The row gap, pair gap and dividers. Without it rows sit ACTION_GAPS.standard.stack apart and
  // value.gap sets the switch-to-word gap.
  readonly spacing?: FormRowSpacing;
  readonly padding?: FormRowSides;
  readonly align?: FormRowAlign;
  // The icon column's width and the icon's side; offset is its top below the row's content top
  // when aligned to the start. Omit for a list without icons.
  readonly icon?: { readonly offset?: number; readonly size: number; readonly slot: number };
  // The switch's art-locked size.
  readonly switch?: { readonly height: number; readonly width: number };
  readonly value?: {
    // The word's right side bearing: its ink's right edge ends on the switch's for "end", and its
    // ink, not its box, centres on the switch for "center".
    readonly bearing?: number;
    // Centre the whole value stack in a start-aligned row in normal flow.
    readonly flowAlign?: "center";
    // Between the switch and the state word.
    readonly gap?: number;
    // The value stack's top below the row's content top when aligned to the start.
    readonly offset?: number;
    readonly state?: FormStatePlacement;
    // A fixed value column width; the widest value stack (max-content) when omitted. A fixed
    // width keeps a centred switch on whole units whatever the words' widths.
    readonly track?: number;
    // The value stack's height in a placed list (formRowsGeometry), which centres the stack by it;
    // the switch's height by default.
    readonly height?: number;
  };
}

export const FORM_ROW_ATTRIBUTES = {
  align: "data-ui-form-align",
  icons: "data-ui-form-icons",
  state: "data-ui-form-state",
} as const;

interface FormRowPresentation {
  // Attribute values for the list element, by attribute name.
  readonly attributes: Readonly<Record<string, string>>;
  // Custom properties for the list element: unitless base px, or a length for the track.
  readonly properties: Readonly<Record<string, number | string>>;
}

// The list's attributes and custom properties for layout. Throws RangeError on a length that is
// not a whole number of units or an unknown placement.
export function formRowPresentation(layout: FormRowLayout): FormRowPresentation {
  const { align = "center", icon, padding, value } = layout;
  const state = value?.state ?? "center";
  if (align !== "center" && align !== "start") {
    throw new RangeError("Unknown form row alignment");
  }
  if (value?.flowAlign !== undefined && value.flowAlign !== "center") {
    throw new RangeError("Unknown form value flow alignment");
  }
  if (state !== "center" && state !== "end") {
    throw new RangeError("Unknown state word placement");
  }
  checkOptionalWholeUnits("height", 0, layout.height);
  checkOptionalWholeUnits("columnGap", 0, layout.columnGap);
  checkOptionalWholeUnits("iconTextGap", 0, layout.iconTextGap);
  checkOptionalWholeUnits("spacing.rowGap", 0, layout.spacing?.rowGap);
  checkOptionalWholeUnits("spacing.pairGap", 0, layout.spacing?.pairGap);
  checkOptionalWholeUnits("spacing.dividerThickness", 1, layout.spacing?.dividerThickness);
  if (
    layout.spacing?.dividerThickness !== undefined &&
    layout.spacing.dividerThickness > layout.spacing.rowGap
  ) {
    throw new RangeError("A form divider must fit between rows");
  }
  for (const side of ["bottom", "left", "right", "top"] as const) {
    checkOptionalWholeUnits(`padding.${side}`, 0, padding?.[side]);
  }
  checkOptionalWholeUnits("icon.slot", 1, icon?.slot);
  checkOptionalWholeUnits("icon.size", 1, icon?.size);
  checkOptionalWholeUnits("icon.offset", 0, icon?.offset);
  checkOptionalWholeUnits("switch.width", 1, layout.switch?.width);
  checkOptionalWholeUnits("switch.height", 1, layout.switch?.height);
  checkOptionalWholeUnits("value.bearing", 0, value?.bearing);
  checkOptionalWholeUnits("value.gap", 0, value?.gap);
  checkOptionalWholeUnits("value.offset", 0, value?.offset);
  checkOptionalWholeUnits("value.track", 1, value?.track);
  checkOptionalWholeUnits("value.height", 0, value?.height);
  if (icon !== undefined && icon.size > icon.slot) {
    throw new RangeError("The icon must fit its slot");
  }
  const properties: Record<string, number | string> = {
    "--ui-form-row-column-gap": layout.columnGap,
    "--ui-form-row-height": layout.height,
    "--ui-form-row-padding-bottom": padding?.bottom ?? 0,
    "--ui-form-row-padding-left": padding?.left ?? 0,
    "--ui-form-row-padding-right": padding?.right ?? 0,
    "--ui-form-row-padding-top": padding?.top ?? 0,
    "--ui-form-rows-gap": layout.spacing?.rowGap ?? ACTION_GAPS.standard.stack,
    "--ui-form-state-bearing": value?.bearing ?? 0,
    "--ui-form-value-gap": layout.spacing?.pairGap ?? value?.gap ?? 0,
    "--ui-form-value-offset": value?.offset ?? 0,
  };
  if (icon !== undefined && layout.iconTextGap !== undefined) {
    properties["--ui-form-icon-text-gap"] = layout.iconTextGap;
  }
  if (layout.spacing !== undefined) {
    properties["--ui-form-label-gap"] = layout.spacing.pairGap;
  }
  if (icon !== undefined) {
    properties["--ui-form-icon-offset"] = icon.offset ?? 0;
    properties["--ui-form-icon-size"] = icon.size;
    properties["--ui-form-icon-slot"] = icon.slot;
  }
  if (layout.switch !== undefined) {
    properties["--ui-switch-height"] = layout.switch.height;
    properties["--ui-switch-width"] = layout.switch.width;
  }
  if (value?.track !== undefined) {
    properties["--ui-form-value-track"] = `calc(var(--ui-unit, 1) * ${value.track} * 1px)`;
  }
  return {
    attributes: {
      [FORM_ROW_ATTRIBUTES.align]: align,
      [FORM_ROW_ATTRIBUTES.icons]: icon === undefined ? "none" : "slot",
      [FORM_ROW_ATTRIBUTES.state]: state,
    },
    properties,
  };
}

// A row of a placed list, in the list's order: its height (the layout's by default), which places
// its track, content, art and face as the layout's height would, so rows of different heights
// share one list; whether it is a switch row, a slider row's lane (SliderLayout: the first line's
// height, the gap under it, the lane's height and its insets from the content sides), a
// one-action row's face size, its press dip, and the gap above it from the previous row (the
// layout's row gap by default; none above the first).
export interface FormRowPaintedBounds {
  // Vertical edges of the painted field group, relative to the top of the hit area.
  readonly top: number;
  readonly bottom: number;
}

export interface FormRowsRow {
  // Intrinsic value stack height at the current fit, in logical units. May be fractional.
  readonly valueHeight?: number;
  readonly painted?: FormRowPaintedBounds;
  readonly height?: number;
  readonly switch?: boolean;
  readonly lane?: {
    readonly gap?: number;
    readonly height: number;
    readonly inset?: { readonly left?: number; readonly right?: number };
    readonly line: number;
  };
  readonly action?: { readonly height: number; readonly width: number };
  readonly pressDip?: number;
  readonly gap?: number;
  // This row's value stack top below its first line's top, in place of the layout's value.offset,
  // such as a switch aligned to its label's cap. Start-aligned lists only.
  readonly valueOffset?: number;
}

// A placed list: its width and corner in whole units, its shown rows, the projection that maps
// edges to the caller's space, as for arrangeActions, and artPixel, the whole output length of one
// art pixel (one unit of art), which keeps art-locked parts at their art size (projectArtRect).
export interface FormRowsContext {
  readonly width: number;
  readonly rows: readonly FormRowsRow[];
  readonly origin?: Point;
  // Measured value stacks can pass fractional vertical edges. Output remains whole pixels.
  readonly project?: ActionProjection;
  readonly artPixel?: number;
}

export interface PlacedFormRow {
  // The row's box: its face and press target, exactly its height.
  readonly row: Rect;
  readonly dividerBefore?: Rect;
  // Inside the padding.
  readonly content: Rect;
  // The first line, which holds the icon, label and value: the content, or above a slider's lane.
  readonly line: Rect;
  // The icon slot and the icon art in it.
  readonly slot?: Rect;
  readonly icon?: Rect;
  readonly label: Rect;
  readonly value: Rect;
  // The value stack: the switch over its state word, at value.height.
  readonly stack: Rect;
  readonly switch?: Rect;
  readonly lane?: Rect;
  // A one-action row's face.
  readonly face?: Rect;
  // How far the row's art moves down while pressed.
  readonly pressDip?: number;
}

export interface FormRowsGeometry {
  readonly list: Rect;
  readonly rows: readonly PlacedFormRow[];
}

// The rule centred in the projected interval between two rows' painted bounds, thickness units
// thick where it fits, across the projected span. Undefined where the projected interval is empty.
function dividerBetween(
  project: ActionProjection,
  across: { from: number; to: number },
  down: { from: number; to: number },
  thickness: number,
): Rect | undefined {
  const start = project.y(down.from);
  const gap = project.y(down.to) - start;
  if (gap <= 0) {
    return undefined;
  }
  const preferred = Math.max(1, project.y(down.from + thickness) - start);
  // Match interval parity to keep the clearances equal on the projected grid.
  const ruleHeight = Math.min(gap, preferred + (Math.abs(gap - preferred) % 2));
  const x = project.x(across.from);
  return {
    height: ruleHeight,
    width: project.x(across.to) - x,
    x,
    y: start + (gap - ruleHeight) / 2,
  };
}

// Places a list's rows as formRow.css lays them out, for a caller that places every part on its
// own grid: rows exactly their own heights, each its gap below the one before (the layout's row gap
// by default); the padding, then the icon slot, the label column and the value column, columnGap
// apart, the value column value.track wide at the content's end. The icon is centred in its slot;
// down the first line the icon and the value stack are centred, or with align "start" at their
// offsets. A switch is at the value column's end, or for a centred state word midway along it
// with the odd unit right, and the word centres on the switch (formRow.css). A slider's lane is
// gap under its first line, inset from the content sides. A one-action row's face is centred in
// the whole row, padding included. Each odd unit goes right or below. Every
// edge is projected on its own, but with artPixel the icon and switch keep their art size from
// their projected corner and a press dip is that many art pixels; without it a press dip is
// projected from the row's top.
// Throws RangeError on an invalid layout, a list without value.track, or rows that do not fit.
export function formRowsGeometry(
  context: FormRowsContext,
  layout: FormRowLayout,
): FormRowsGeometry {
  formRowPresentation(layout);
  const { artPixel, origin = { x: 0, y: 0 }, rows, width } = context;
  const project = context.project ?? IDENTITY_PROJECTION;
  checkOptionalWholeUnits("width", 0, width);
  checkOptionalWholeUnits("origin.x", Number.MIN_SAFE_INTEGER, origin.x);
  checkOptionalWholeUnits("origin.y", Number.MIN_SAFE_INTEGER, origin.y);
  if (artPixel !== undefined) {
    checkArtPixel(artPixel);
  }
  const { align = "center", columnGap, icon, padding, value } = layout;
  const listGap = layout.spacing?.rowGap ?? ACTION_GAPS.standard.stack;
  const dividerThickness = layout.spacing?.dividerThickness;
  const track = value?.track;
  if (track === undefined) {
    throw new RangeError("A placed form row list needs a fixed value.track");
  }
  const pad = { bottom: 0, left: 0, right: 0, top: 0, ...padding };
  const iconTextGap = layout.iconTextGap ?? columnGap;
  const labelX = pad.left + (icon === undefined ? 0 : icon.slot + iconTextGap);
  const valueX = width - pad.right - track;
  if (valueX - columnGap < labelX) {
    throw new RangeError("The form row's columns exceed its width");
  }
  const down = (box: { height: number; y: number }, height: number, offset: number | undefined) =>
    align === "start" ? box.y + (offset ?? 0) : box.y + Math.floor((box.height - height) / 2);
  const placed: PlacedFormRow[] = [];
  // Every rect from the list's corner, then moved to origin and projected: its edges on their
  // own, or for art its corner.
  const shift = (rect: Rect): Rect => ({ ...rect, x: origin.x + rect.x, y: origin.y + rect.y });
  const at = (rect: Rect): Rect => projectRect(project, shift(rect));
  const art = (rect: Rect): Rect => projectArtRect(project, artPixel, shift(rect));
  let y = 0;
  let extent = 0;
  let previousPaintedBottom = 0;
  const placeRow = (entry: (typeof rows)[number], i: number) => {
    checkOptionalWholeUnits("row gap", 0, entry.gap);
    const height = entry.height ?? layout.height;
    checkOptionalWholeUnits("row height", 0, height);
    const { bottom, top } = entry.painted ?? { bottom: height, top: 0 };
    checkOptionalWholeUnits("painted.top", 0, top);
    checkOptionalWholeUnits("painted.bottom", top, bottom);
    if (bottom > height || (entry.painted !== undefined && top === bottom)) {
      throw new RangeError("Painted field bounds must fit inside the row");
    }
    if (i > 0) {
      const nextY = previousPaintedBottom + (entry.gap ?? listGap) - top;
      if (nextY < y) {
        throw new RangeError("Form row hit areas must start in row order");
      }
      y = nextY;
    }
    checkOptionalWholeUnits("pressDip", 0, entry.pressDip);
    checkOptionalWholeUnits("valueOffset", 0, entry.valueOffset);
    if (entry.valueOffset !== undefined && align !== "start") {
      throw new RangeError("A row's value offset needs a start-aligned list");
    }
    if (pad.top + pad.bottom > height) {
      throw new RangeError("A form row's padding exceeds its height");
    }
    const content = { height: height - pad.top - pad.bottom, x: pad.left, y: y + pad.top };
    const contentWidth = width - pad.left - pad.right;
    const { action, lane } = entry;
    if (lane !== undefined) {
      checkOptionalWholeUnits("lane.line", 0, lane.line);
      checkOptionalWholeUnits("lane.gap", 0, lane.gap);
      checkOptionalWholeUnits("lane.height", 1, lane.height);
      checkOptionalWholeUnits("lane.inset.left", 0, lane.inset?.left);
      checkOptionalWholeUnits("lane.inset.right", 0, lane.inset?.right);
    }
    if (action !== undefined) {
      checkOptionalWholeUnits("action.width", 1, action.width);
      checkOptionalWholeUnits("action.height", 1, action.height);
      if (action.width > width || action.height > height) {
        throw new RangeError("A one-action row's face must fit its row");
      }
    }
    const line = { ...content, height: lane?.line ?? content.height };
    const across = (x: number, w: number): Rect => ({
      height: line.height,
      width: w,
      x,
      y: line.y,
    });
    const measuredHeight = entry.valueHeight;
    if (measuredHeight !== undefined && (!Number.isFinite(measuredHeight) || measuredHeight < 0)) {
      throw new RangeError("Measured value height must be finite and nonnegative");
    }
    const stackHeight =
      measuredHeight ?? value?.height ?? (entry.switch === true ? (layout.switch?.height ?? 0) : 0);
    const stackY =
      measuredHeight !== undefined && align === "center"
        ? line.y + (line.height - stackHeight) / 2
        : down(line, stackHeight, entry.valueOffset ?? value?.offset);
    // The separate units pass returns measured edges before snapping. Explicit projection
    // still checks the output grid, including when the switch keeps its art-locked size.
    const measuredUnits = measuredHeight !== undefined && context.project === undefined;
    if (entry.switch === true && layout.switch === undefined) {
      throw new RangeError("A switch row needs the layout's switch size");
    }
    const stack = {
      height: stackHeight,
      width: track,
      x: valueX,
      y: stackY,
    };
    const sw = layout.switch;
    const switchRect =
      entry.switch !== true || sw === undefined
        ? undefined
        : {
            ...sw,
            x:
              (value?.state ?? "center") === "end"
                ? valueX + track - sw.width
                : valueX + Math.floor((track - sw.width) / 2),
            y: stackY,
          };
    const left = (lane?.inset?.left ?? 0) + pad.left;
    const laneWidth = contentWidth - (lane?.inset?.left ?? 0) - (lane?.inset?.right ?? 0);
    if (lane !== undefined && laneWidth < 0) {
      throw new RangeError("A slider lane's insets exceed its row");
    }
    const row = at({ height, width, x: 0, y });
    let dividerBefore: Rect | undefined;
    if (i > 0 && dividerThickness !== undefined) {
      if ((entry.gap ?? listGap) < dividerThickness) {
        throw new RangeError("A form divider must fit between rows");
      }
      dividerBefore = dividerBetween(
        project,
        { from: origin.x + pad.left, to: origin.x + width - pad.right },
        { from: origin.y + previousPaintedBottom, to: origin.y + y + top },
        dividerThickness,
      );
    }
    const dip = entry.pressDip;
    placed.push({
      content: at({ ...content, width: contentWidth }),
      ...(dividerBefore === undefined ? {} : { dividerBefore }),
      label: at(across(labelX, valueX - columnGap - labelX)),
      line: at({ ...line, width: contentWidth }),
      row,
      stack: measuredUnits ? shift(stack) : at(stack),
      value: at(across(valueX, track)),
      ...(icon === undefined
        ? {}
        : {
            icon: art({
              height: icon.size,
              width: icon.size,
              x: pad.left + Math.floor((icon.slot - icon.size) / 2),
              y: down(line, icon.size, icon.offset),
            }),
            slot: at(across(pad.left, icon.slot)),
          }),
      ...(switchRect === undefined
        ? {}
        : {
            switch: measuredUnits
              ? shift({
                  ...switchRect,
                  height: switchRect.height * (artPixel ?? 1),
                  width: switchRect.width * (artPixel ?? 1),
                })
              : art(switchRect),
          }),
      ...(lane === undefined
        ? {}
        : {
            lane: at({
              height: lane.height,
              width: laneWidth,
              x: left,
              y: line.y + line.height + (lane.gap ?? 0),
            }),
          }),
      ...(action === undefined
        ? {}
        : {
            face: at({
              ...action,
              x: Math.floor((width - action.width) / 2),
              y: y + Math.floor((height - action.height) / 2),
            }),
          }),
      ...(dip === undefined
        ? {}
        : {
            pressDip:
              artPixel === undefined
                ? at({ height: dip, width: 0, x: 0, y }).height
                : dip * artPixel,
          }),
    });
    previousPaintedBottom = y + bottom;
    extent = Math.max(extent, y + height);
  };
  rows.forEach((entry, i) => {
    try {
      placeRow(entry, i);
    } catch (error) {
      // Names the row, so the caller can find it in a long list.
      throw error instanceof RangeError
        ? new RangeError(`rows[${i}]: ${error.message}`, { cause: error })
        : error;
    }
  });
  return { list: at({ height: extent, width, x: 0, y: 0 }), rows: placed };
}

// A row in a gap fit: its height and painted bounds as formRowsGeometry takes them.
interface FormRowGapRow {
  readonly height: number;
  readonly painted?: FormRowPaintedBounds;
}

interface FormRowGapContext {
  // The height every stack must fit, in units: the form's room without scrolling.
  readonly room: number;
  // The gap to keep where it fits. Default FORM_ROW_SPACING.rowGap.
  readonly preferred?: number;
  // The least gap. Default: the least gap that keeps adjacent rows' hit boxes disjoint, the
  // largest of each pair's clear room below the upper row's paint and above the lower row's.
  readonly minimum?: number;
}

// One uniform row gap for every stack of a form, such as its columns: the visible clearance
// between adjacent rows' painted bounds, as formRowsGeometry places rows with spacing.rowGap.
// It is the largest whole gap from minimum to preferred with which every stack's extent (its last
// row's top plus its height) fits room, or minimum when none does, so the form scrolls only at its
// least gap. A default minimum above preferred is returned as it is, since a smaller gap would
// overlap hit boxes. Throws RangeError on lengths that are not whole units (room may be any finite
// nonnegative number), painted bounds outside their row, or a given minimum above preferred.
export function fitFormRowGap(
  context: FormRowGapContext,
  stacks: readonly (readonly FormRowGapRow[])[],
): number {
  const { preferred = FORM_ROW_SPACING.rowGap, room } = context;
  if (!Number.isFinite(room) || room < 0) {
    throw new RangeError("room must be finite and nonnegative");
  }
  checkOptionalWholeUnits("preferred", 0, preferred);
  checkOptionalWholeUnits("minimum", 0, context.minimum);
  if (context.minimum !== undefined && context.minimum > preferred) {
    throw new RangeError("The least form row gap must not exceed the preferred gap");
  }
  const bounds = stacks.map((rows) =>
    rows.map(({ height, painted }) => {
      checkOptionalWholeUnits("row height", 0, height);
      const { bottom, top } = painted ?? { bottom: height, top: 0 };
      checkOptionalWholeUnits("painted.top", 0, top);
      checkOptionalWholeUnits("painted.bottom", top, bottom);
      if (bottom > height) {
        throw new RangeError("Painted field bounds must fit inside the row");
      }
      return { bottom, height, top };
    }),
  );
  let disjoint = 0;
  for (const rows of bounds) {
    rows.forEach((row, i) => {
      const next = rows[i + 1];
      if (next !== undefined) {
        disjoint = Math.max(disjoint, row.height - row.bottom + next.top);
      }
    });
  }
  const minimum = context.minimum ?? disjoint;
  if (minimum > preferred) {
    return minimum;
  }
  // A stack's extent is fixed plus one gap per adjacent pair: the largest gap that fits each.
  let gap = preferred;
  for (const rows of bounds) {
    const last = rows.at(-1);
    if (last === undefined) {
      continue;
    }
    const fixed =
      rows.reduce((sum, row, i) => (i === 0 ? sum : sum + rows[i - 1]!.bottom - row.top), 0) +
      last.height;
    const pairs = rows.length - 1;
    if (pairs === 0) {
      if (fixed > room) {
        return minimum;
      }
      continue;
    }
    gap = Math.min(gap, Math.floor((room - fixed) / pairs));
  }
  return Math.max(minimum, gap);
}

interface FormRowTargetsContext {
  // The visible clearance between adjacent rows' painted fields, in whole units.
  readonly gap: number;
  // The least height of each row's press target, in whole units.
  readonly minimumTarget: number;
}

export interface FormRowTargets {
  readonly gap: number;
  // Each row for formRowsGeometry with spacing.rowGap set to gap: its target's height and its
  // painted field inside it.
  readonly rows: readonly FormRowGapRow[];
  // The list's height: the last target's bottom.
  readonly extent: number;
  // Whether every target ends at or above the next row's paint, so targets never cover another
  // row's field.
  readonly fits: boolean;
}

// Press targets around painted fields, such as a form's measured rows (each the height of its
// painted field group): the fields stacked gap apart, and each target running from the previous
// target's bottom to the furthest of its own paint's bottom, the midpoint of the gap below it and
// its top plus minimumTarget, so targets extend past their paint into free space without
// overlapping. Throws RangeError on lengths that are not whole units.
export function formRowTargets(
  context: FormRowTargetsContext,
  paints: readonly number[],
): FormRowTargets {
  const { gap, minimumTarget } = context;
  checkOptionalWholeUnits("gap", 0, gap);
  checkOptionalWholeUnits("minimumTarget", 0, minimumTarget);
  let next = 0;
  const fields = paints.map((height) => {
    checkOptionalWholeUnits("paint", 0, height);
    const top = next;
    next += height + gap;
    return { bottom: top + height, top };
  });
  let hitTop = 0;
  let fits = true;
  const rows = fields.map((field, i) => {
    const following = fields[i + 1];
    const middle =
      following === undefined ? field.bottom : Math.floor((field.bottom + following.top) / 2);
    const hitBottom = Math.max(hitTop + minimumTarget, field.bottom, middle);
    fits &&= following === undefined || hitBottom <= following.top;
    const row = {
      height: hitBottom - hitTop,
      painted: { bottom: field.bottom - hitTop, top: field.top - hitTop },
    };
    hitTop = hitBottom;
    return row;
  });
  return { extent: hitTop, fits, gap, rows };
}

interface FitFormRowTargetsContext {
  // The height the list must fit without scrolling.
  readonly room: number;
  readonly minimumTarget: number;
  // The gap to keep where it fits. Default FORM_ROW_SPACING.rowGap.
  readonly preferred?: number;
  // The least gap. Default 0.
  readonly minimum?: number;
  // How far each try shrinks the gap, such as 2 for a divider's two clearances. Default 1.
  readonly step?: number;
}

// One gap for a form's rows with their targets (formRowTargets): from preferred down to minimum
// by step, the first gap whose targets fit and whose extent fits room. Where none fits room, the
// smallest gap whose targets fit, and where no gap's targets fit, the larger of preferred and
// minimumTarget, so the list scrolls rather than covering a field. Throws RangeError on lengths
// that are not whole units, a step below 1 or a minimum above preferred.
export function fitFormRowTargets(
  context: FitFormRowTargetsContext,
  paints: readonly number[],
): FormRowTargets {
  const {
    minimum = 0,
    minimumTarget,
    preferred = FORM_ROW_SPACING.rowGap,
    room,
    step = 1,
  } = context;
  if (!Number.isFinite(room) || room < 0) {
    throw new RangeError("room must be finite and nonnegative");
  }
  checkOptionalWholeUnits("preferred", 0, preferred);
  checkOptionalWholeUnits("minimum", 0, minimum);
  checkOptionalWholeUnits("step", 1, step);
  if (minimum > preferred) {
    throw new RangeError("The least form row gap must not exceed the preferred gap");
  }
  let fallback: FormRowTargets | undefined;
  for (let gap = preferred; gap >= minimum; gap -= step) {
    const targets = formRowTargets({ gap, minimumTarget }, paints);
    if (targets.fits) {
      if (targets.extent <= room) {
        return targets;
      }
      fallback = targets;
    }
  }
  return (
    fallback ?? formRowTargets({ gap: Math.max(preferred, minimumTarget), minimumTarget }, paints)
  );
}
