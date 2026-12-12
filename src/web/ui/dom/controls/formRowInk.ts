import type { FormRowPaintedBounds } from "../../../../ui/layout/formRow.ts";
import { type FrameAxes, frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import type { FormRowInkSpacing, FormRowView } from "./formRow.ts";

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
  // On a placed switch row with shared spacing, balance the estimated paint by moving its
  // leading group. Measure after the pair insets and the final row and value heights are set.
  readonly balanceLeading?: boolean;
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
  const above = baseline - measure.measureText(firstText).actualBoundingBoxAscent;
  const below = lineHeight - baseline - measure.measureText(lastText).actualBoundingBoxDescent;
  const top = box.y - rowTop;
  return { above, below, bottom: top + lines * lineHeight - below, top: top + above };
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

// The sum of the union's edges increases monotonically with the leading offset. Start
// at the feasible offset closest to zero, then search only toward better balance.
function balanceLeading(height: number, leading: InkBounds, value: InkBounds): number | undefined {
  const min = -leading.top;
  const max = height - leading.bottom;
  if (min > max || value.top < 0 || value.bottom > height) {
    return undefined;
  }
  const residual = (offset: number) =>
    Math.min(leading.top + offset, value.top) +
    Math.max(leading.bottom + offset, value.bottom) -
    height;
  let near = Math.max(min, Math.min(0, max));
  const initial = residual(near);
  if (Math.abs(initial) < 1e-6) {
    return near;
  }
  const direction = Math.sign(initial);
  let far = direction > 0 ? min : max;
  // If zero residual is unreachable, find the nearest point with the best residual.
  const target = Math.max(0, direction * residual(far)) * direction;
  while (Math.abs(far - near) > 1e-6) {
    const mid = (near + far) / 2;
    if (direction * (residual(mid) - target) > 1e-9) {
      near = mid;
    } else {
      far = mid;
    }
  }
  return far;
}

// The row's ink insets, painted bounds, value stack height and label ink top. Throws RangeError on a unit that is
// not positive or a shown text part without a font size.
export function measureFormRowPaint(context: FormRowInkContext, row: FormRowView): FormRowPaint {
  const { unit } = context;
  if (!Number.isFinite(unit) || unit <= 0) {
    throw new RangeError("unit must be a positive number of CSS px");
  }
  const { element } = row;
  const placed = element.parentElement?.matches(
    ".ui-form-rows[data-ui-form-projected][data-ui-form-spacing]",
  );
  const balance = context.balanceLeading === true && placed === true && row.switch !== undefined;
  const property = "--ui-form-leading-offset-px";
  const previous = balance ? element.style.getPropertyValue(property) : "";
  if (previous !== "") {
    // Read the unshifted layout so CSS layout rounding cannot accumulate on refits.
    element.style.setProperty(property, "0");
  }
  try {
    return measurePaint(context, row, balance);
  } finally {
    if (previous !== "") {
      element.style.setProperty(property, previous);
    }
  }
}

function measurePaint(
  context: FormRowInkContext,
  row: FormRowView,
  balance: boolean,
): FormRowPaint {
  const { unit } = context;
  const axes = readFrameAxes(row.element.ownerDocument);
  const rowBox = frameBox(axes, row.element);
  const label = shown(row.label) ? textInk(context, axes, rowBox.y, row.label) : undefined;
  const note = shown(row.note) ? textInk(context, axes, rowBox.y, row.note) : undefined;
  const state = shown(row.state) ? textInk(context, axes, rowBox.y, row.state) : undefined;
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
  const value = union([state, boxInk(row.switch)]);
  const offset =
    balance && leading !== undefined && value !== undefined
      ? balanceLeading(rowBox.height, leading, value)
      : undefined;
  const fitted = union([leading === undefined ? undefined : shift(leading, offset ?? 0), value]);
  const height = Math.max(0, Math.round(rowBox.height / unit));
  const clampUnits = (length: number) => Math.min(height, Math.max(0, length));
  const painted =
    fitted === undefined
      ? { bottom: height, top: 0 }
      : {
          bottom: clampUnits(Math.ceil(fitted.bottom / unit - 1e-6)),
          top: clampUnits(Math.floor(fitted.top / unit + 1e-6)),
        };
  const ink: FormRowInkSpacing = {
    ...(offset === undefined ? {} : { leadingOffsetPx: offset }),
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
  return {
    ink,
    ...(label === undefined ? {} : { labelInkTopPx: label.top - contentTop }),
    painted: { bottom: Math.max(painted.bottom, painted.top), top: painted.top },
    ...(valueShown ? { valueHeight: frameBox(axes, row.value).height / unit } : {}),
  };
}
