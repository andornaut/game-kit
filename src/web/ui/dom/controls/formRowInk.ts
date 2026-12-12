import { DIVIDER_CLEARANCE } from "../../../../ui/controlPresentation.ts";
import type { FormRowPaintedBounds } from "../../../../ui/layout/formRow.ts";
import { pageRectToFrame } from "../../../../view/index.ts";
import { type FrameAxes, frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import type { FormRowInkSpacing, FormRowView } from "./formRow.ts";
import { placedDividers } from "./placedRows.ts";

// Measures a form row's painted text from its fonts, for the shared form spacing: the ink insets
// setInkSpacing takes, so the label-to-note and control-to-state clearances are visible ink, and
// the row's painted bounds and value stack height, which a placed list (place) and fitFormRowGap
// take. Assumptions: every text part uses one font face whose em-normalised ascent and descent
// the game gives; a text part's lines are its box height over its line height, with the baseline
// of each line box at (lineHeight + (ascent - descent) * fontSize) / 2; the first and last lines'
// ink extents are those of the whole text (a note's own lines when it has more than one), which
// can only overstate the paint. Measure after setInkSpacing for painted bounds that include it.
// Boxes are measured in the page frame's axes (frameBox), so a turned frame measures as unturned.

export interface FormRowInkContext {
  // A 2D context used only to measure text.
  readonly measure: CanvasRenderingContext2D;
  // CSS px per unit, such as readUnit(row.element).
  readonly unit: number;
  // The font face's ascent and descent per em, as in its metrics table (such as 0.8 and 0.2).
  readonly fontFace: { readonly ascent: number; readonly descent: number };
}

export interface FormRowPaint {
  // From the row box's top, in whole units: top rounded down, bottom up.
  readonly painted: FormRowPaintedBounds;
  // The value stack's height in units, with a switch or a shown state word.
  readonly valueHeight?: number;
  readonly ink: FormRowInkSpacing;
  // With a shown label: its first line's ink top in CSS px from the top of the row's padded
  // content, the place setInkSpacing's iconTopPx takes, so an icon can top-align with the label's
  // ink, such as { iconTopPx: labelInkTopPx - iconInsetPx }.
  readonly labelInkTopPx?: number;
}

// Ink extent in CSS px from the row box's top.
interface InkBounds {
  readonly bottom: number;
  readonly top: number;
}

interface TextInk extends InkBounds {
  // Empty space above the first line's ink and below the last line's.
  readonly above: number;
  readonly below: number;
  readonly fromTextRange?: InkBounds;
}

function shown(element: HTMLElement | undefined): element is HTMLElement {
  return (
    element !== undefined &&
    element.isConnected &&
    !element.hidden &&
    (element.textContent ?? "") !== ""
  );
}

function textInk(
  context: FormRowInkContext,
  axes: FrameAxes,
  rowTop: number,
  element: HTMLElement,
  scoreBalance: boolean,
): TextInk {
  const view = element.ownerDocument.defaultView!;
  const style = view.getComputedStyle(element);
  const fontSize = Number.parseFloat(style.fontSize);
  if (!Number.isFinite(fontSize) || fontSize <= 0) {
    throw new RangeError("A measured form row text part needs a font size");
  }
  const { ascent, descent } = context.fontFace;
  const parsedLine = Number.parseFloat(style.lineHeight);
  const lineHeight = Number.isFinite(parsedLine) ? parsedLine : fontSize * (ascent + descent);
  const box = frameBox(axes, element);
  const lines = Math.max(1, Math.round(box.height / lineHeight));
  const { measure } = context;
  measure.font = [style.fontStyle, style.fontWeight, `${fontSize}px`, style.fontFamily]
    .filter((part) => part !== "" && part !== "normal")
    .join(" ");
  const parts = [...element.children].map((child) => child.textContent ?? "");
  const firstText = parts.length > 1 ? parts[0]! : (element.textContent ?? "");
  const lastText = parts.length > 1 ? parts.at(-1)! : (element.textContent ?? "");
  const baseline = (lineHeight + (ascent - descent) * fontSize) / 2;
  const first = measure.measureText(firstText);
  const last = firstText === lastText ? first : measure.measureText(lastText);
  const above = baseline - first.actualBoundingBoxAscent;
  const below = lineHeight - baseline - last.actualBoundingBoxDescent;
  const top = box.y - rowTop;
  const fromTextRange =
    scoreBalance &&
    lines === 1 &&
    element.childNodes.length === 1 &&
    element.firstChild?.nodeType === 3
      ? textRangeInk(axes, rowTop, box.y, box.height, element, first)
      : undefined;
  return {
    above,
    below,
    bottom: top + lines * lineHeight - below,
    ...(fromTextRange === undefined ? {} : { fromTextRange }),
    top: top + above,
  };
}

// A plain single line's DOM text range starts at the font box, whose ascent backs
// out the laid-out baseline. Use that baseline to score balance independently of
// the font-face formula. Keep the original insets and fit/clearance bounds.
function textRangeInk(
  axes: FrameAxes,
  rowTop: number,
  boxTop: number,
  boxHeight: number,
  element: HTMLElement,
  metrics: TextMetrics,
): InkBounds | undefined {
  const ascent = metrics.fontBoundingBoxAscent;
  if (!Number.isFinite(ascent) || ascent <= 0) {
    return undefined;
  }
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const { height, left: x, top: y, width } = range.getBoundingClientRect();
  const rect = pageRectToFrame(axes.turn, axes.frame, { height, width, x, y });
  const baseline = rect.y + ascent;
  if (rect.height <= 0 || baseline < boxTop || baseline > boxTop + boxHeight) {
    return undefined;
  }
  return {
    bottom: baseline - rowTop + metrics.actualBoundingBoxDescent,
    top: baseline - rowTop - metrics.actualBoundingBoxAscent,
  };
}

function union(parts: readonly (InkBounds | undefined)[]): InkBounds | undefined {
  const visible = parts.filter((part): part is InkBounds => part !== undefined);
  if (visible.length === 0) {
    return undefined;
  }
  return {
    bottom: Math.max(...visible.map((part) => part.bottom)),
    top: Math.min(...visible.map((part) => part.top)),
  };
}

function shift(bounds: InkBounds, offset: number): InkBounds {
  return { bottom: bounds.bottom + offset, top: bounds.top + offset };
}

interface MeasuredRow {
  readonly leading: InkBounds | undefined;
  readonly value: InkBounds | undefined;
  readonly top: number;
  readonly height: number;
  readonly paint: Omit<FormRowPaint, "painted">;
  readonly divider: InkBounds | undefined;
  readonly scoreLeading: InkBounds | undefined;
  readonly scoreValue: InkBounds | undefined;
}

// The sum of the union's edges increases monotonically with the shift. Find the
// whole CSS px shift with the smallest residual, breaking ties toward zero.
function bestShift(row: MeasuredRow, min: number, max: number): number {
  const { height, scoreLeading: leading, scoreValue: value } = row;
  if (leading === undefined || value === undefined) {
    return 0;
  }
  const residual = (offset: number) =>
    Math.min(leading.top + offset, value.top) +
    Math.max(leading.bottom + offset, value.bottom) -
    height;
  let near = Math.max(min, Math.min(0, max));
  const direction = Math.sign(residual(near));
  if (direction === 0) {
    return near;
  }
  let far = direction > 0 ? min : max;
  const target = Math.max(0, direction * residual(far));
  while (Math.abs(far - near) > 1) {
    const mid = Math.trunc((near + far) / 2);
    if (direction * residual(mid) > target) {
      near = mid;
    } else {
      far = mid;
    }
  }
  return Math.abs(residual(near)) <= Math.abs(residual(far)) ? near : far;
}

function checkUnit(unit: number): void {
  if (!Number.isFinite(unit) || unit <= 0) {
    throw new RangeError("unit must be a positive number of CSS px");
  }
}

// Computes the optical insets and estimated paint for normal row placement.
export function measureFormRowPaint(context: FormRowInkContext, row: FormRowView): FormRowPaint {
  checkUnit(context.unit);
  return paintAt(context.unit, measurePaint(context, row, false));
}

// Pass every visible switch row of one list in block order after placement and any compaction.
// rowGap is the selected gap in logical units. Apply each returned leadingOffsetPx alongside
// the row's existing pair and icon insets. Drop any previous offset when the new one is absent.
// The returned bounds describe the shifted paint for inspection. Keep the original bounds in
// place/fitFormRowGap so a later projection cannot feed a shifted bound back into placement.
export function balanceFormRowLeading(
  context: FormRowInkContext,
  rowGap: number,
  rows: readonly FormRowView[],
): { readonly paints: readonly FormRowPaint[]; readonly requiredClearanceFeasible: boolean } {
  checkUnit(context.unit);
  if (!Number.isFinite(rowGap) || rowGap < 0) {
    throw new RangeError("rowGap must be nonnegative and finite");
  }
  const list = rows[0]?.element.parentElement;
  const shownRows = [...(list?.children ?? [])].filter((child) =>
    child.matches(".ui-form-row:not([hidden]), .ui-form-heading:not([hidden])"),
  );
  if (
    rows.length > 0 &&
    (!list?.matches(".ui-form-rows[data-ui-form-projected][data-ui-form-spacing]") ||
      shownRows.length !== rows.length ||
      rows.some(
        ({ element, switch: track }, index) => shownRows[index] !== element || track === undefined,
      ))
  ) {
    throw new RangeError(
      "Leading balance needs every shown switch row of one placed list in order",
    );
  }
  const property = "--ui-form-leading-offset-px";
  const previous = rows.map(({ element }) => element.style.getPropertyValue(property));
  const measured = (() => {
    rows.forEach(({ element }, index) => {
      if (previous[index] !== "") {
        element.style.setProperty(property, "0");
      }
    });
    try {
      return rows.map((row) => measurePaint(context, row, true));
    } finally {
      rows.forEach(({ element }, index) => {
        if (previous[index] !== "") {
          element.style.setProperty(property, previous[index]!);
        }
      });
    }
  })();
  const required = constrainedShifts(context.unit, rowGap, measured, true);
  const shifts = required ?? constrainedShifts(context.unit, rowGap, measured, false);
  return {
    paints: measured.map((row, index) => paintAt(context.unit, row, shifts?.[index])),
    requiredClearanceFeasible: required !== undefined,
  };
}

// For neighbours a and b, b's shift must be at least a's shift plus delta. The
// fixed-to-leading and leading-to-fixed distances tighten the per-row intervals.
// Propagate future upper bounds before choosing offsets in reading order.
function constrainedShifts(
  unit: number,
  rowGap: number,
  rows: readonly MeasuredRow[],
  requirePolicy: boolean,
): number[] | undefined {
  const intervals = rows.map((row) => {
    const { height, leading, value } = row;
    if (leading === undefined || value === undefined || value.top < 0 || value.bottom > height) {
      return { delta: 0, max: 0, min: 0 };
    }
    const min = Math.ceil(-leading.top);
    const max = Math.floor(height - leading.bottom);
    const ideal = min <= max ? bestShift(row, min, max) : 0;
    // A neighbour may limit progress toward balance, but it may not push this row
    // farther from balance than the unshifted row.
    return {
      delta: 0,
      max: Math.min(max, Math.max(0, ideal)),
      min: Math.max(min, Math.min(0, ideal)),
    };
  });
  const floor = (baseline: number, required: number) =>
    requirePolicy ? Math.max(baseline, required) : baseline;
  for (let i = 1; i < rows.length; i += 1) {
    const previous = rows[i - 1]!;
    const current = rows[i]!;
    const a = intervals[i - 1]!;
    const b = intervals[i]!;
    const aL = previous.leading && shift(previous.leading, previous.top);
    const bL = current.leading && shift(current.leading, current.top);
    const aV = previous.value && shift(previous.value, previous.top);
    const bV = current.value && shift(current.value, current.top);
    if (aL === undefined || bL === undefined || aV === undefined || bV === undefined) {
      return undefined;
    }
    const end = Math.max(aL.bottom, aV.bottom);
    const start = Math.min(bL.top, bV.top);
    const gap = floor(start - end, rowGap * unit);
    if (bV.top - aV.bottom < gap) {
      return undefined;
    }
    a.max = Math.min(a.max, Math.floor(bV.top - gap - aL.bottom));
    b.min = Math.max(b.min, Math.ceil(aV.bottom + gap - bL.top));
    b.delta = Math.ceil(aL.bottom + gap - bL.top);

    const divider = current.divider;
    if (divider !== undefined) {
      const clearance = DIVIDER_CLEARANCE * unit;
      const before = divider.top - floor(divider.top - end, clearance);
      const after = divider.bottom + floor(start - divider.bottom, clearance);
      if (aV.bottom > before || bV.top < after) {
        return undefined;
      }
      a.max = Math.min(a.max, Math.floor(before - aL.bottom));
      b.min = Math.max(b.min, Math.ceil(after - bL.top));
    }
  }
  for (let i = intervals.length - 1; i > 0; i -= 1) {
    const next = intervals[i]!;
    const current = intervals[i - 1]!;
    current.max = Math.min(current.max, next.max - next.delta);
  }
  const shifts: number[] = [];
  for (const [i, { delta, max, min }] of intervals.entries()) {
    const lower = i === 0 ? min : Math.max(min, shifts[i - 1]! + delta);
    if (lower > max) {
      return undefined;
    }
    shifts.push(bestShift(rows[i]!, lower, max));
  }
  return shifts;
}

function measurePaint(context: FormRowInkContext, row: FormRowView, balance: boolean): MeasuredRow {
  const axes = readFrameAxes(row.element.ownerDocument);
  const rowBox = frameBox(axes, row.element);
  const label = shown(row.label) ? textInk(context, axes, rowBox.y, row.label, balance) : undefined;
  const note = shown(row.note) ? textInk(context, axes, rowBox.y, row.note, balance) : undefined;
  const state = shown(row.state) ? textInk(context, axes, rowBox.y, row.state, balance) : undefined;
  const boxInk = (element: Element | undefined): InkBounds | undefined => {
    if (element === undefined) {
      return undefined;
    }
    const box = frameBox(axes, element);
    const top = box.y - rowBox.y;
    return box.height > 0 ? { bottom: top + box.height, top } : undefined;
  };
  const icons = balance
    ? Array.from(row.element.querySelectorAll(":scope > .ui-form-row-icon > *"), boxInk)
    : [boxInk(row.element.querySelector(".ui-form-row-icon > *") ?? undefined)];
  const leading = union([label, note, ...icons]);
  const track = boxInk(row.switch);
  const value = union([state, track]);
  const ink: FormRowInkSpacing = {
    ...(state === undefined ? {} : { controlStateInsetPx: state.above }),
    ...(label === undefined || note === undefined
      ? {}
      : { labelNoteInsetPx: label.below + note.above }),
  };
  const valueShown = row.switch !== undefined || state !== undefined;
  const rowStyle = row.element.ownerDocument.defaultView!.getComputedStyle(row.element);
  const contentTop =
    (Number.parseFloat(rowStyle.borderTopWidth) || 0) +
    (Number.parseFloat(rowStyle.paddingTop) || 0);
  const rule = balance ? placedDividers.get(row.element) : undefined;
  const dividerBox = rule === undefined ? undefined : frameBox(axes, rule);
  return {
    divider:
      dividerBox === undefined
        ? undefined
        : { bottom: dividerBox.y + dividerBox.height, top: dividerBox.y },
    height: rowBox.height,
    leading,
    paint: {
      ink,
      ...(label === undefined ? {} : { labelInkTopPx: label.top - contentTop }),
      ...(valueShown ? { valueHeight: frameBox(axes, row.value).height / context.unit } : {}),
    },
    scoreLeading: balance
      ? union([label?.fromTextRange ?? label, note?.fromTextRange ?? note, ...icons])
      : undefined,
    scoreValue: balance ? union([state?.fromTextRange ?? state, track]) : undefined,
    top: rowBox.y,
    value,
  };
}

function paintAt(unit: number, row: MeasuredRow, offset?: number): FormRowPaint {
  const fitted = union([row.leading && shift(row.leading, offset ?? 0), row.value]);
  const height = Math.max(0, Math.round(row.height / unit));
  const clampUnits = (length: number) => Math.min(height, Math.max(0, length));
  const painted =
    fitted === undefined
      ? { bottom: height, top: 0 }
      : {
          bottom: clampUnits(Math.ceil(fitted.bottom / unit - 1e-6)),
          top: clampUnits(Math.floor(fitted.top / unit + 1e-6)),
        };
  return {
    ...row.paint,
    ink: { ...row.paint.ink, ...(offset === undefined ? {} : { leadingOffsetPx: offset }) },
    painted: { bottom: Math.max(painted.bottom, painted.top), top: painted.top },
  };
}
