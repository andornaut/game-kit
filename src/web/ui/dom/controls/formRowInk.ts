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

interface TextInk {
  // Ink extent in CSS px from the row box's top.
  readonly bottom: number;
  readonly top: number;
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

// The row's ink insets, painted bounds, value stack height and label ink top. Throws RangeError on a unit that is
// not positive or a shown text part without a font size.
export function measureFormRowPaint(context: FormRowInkContext, row: FormRowView): FormRowPaint {
  const { unit } = context;
  if (!Number.isFinite(unit) || unit <= 0) {
    throw new RangeError("unit must be a positive number of CSS px");
  }
  const axes = readFrameAxes(row.element.ownerDocument);
  const rowBox = frameBox(axes, row.element);
  const label = shown(row.label) ? textInk(context, axes, rowBox.y, row.label) : undefined;
  const note = shown(row.note) ? textInk(context, axes, rowBox.y, row.note) : undefined;
  const state = shown(row.state) ? textInk(context, axes, rowBox.y, row.state) : undefined;
  const boxes = [row.element.querySelector(".ui-form-row-icon > *"), row.switch].flatMap(
    (element) => {
      if (element === null || element === undefined) {
        return [];
      }
      const box = frameBox(axes, element);
      const top = box.y - rowBox.y;
      return box.height > 0 ? [{ bottom: top + box.height, top }] : [];
    },
  );
  const extents = [label, note, state, ...boxes].filter(
    (part): part is { readonly bottom: number; readonly top: number } => part !== undefined,
  );
  const height = Math.max(0, Math.round(rowBox.height / unit));
  const top = Math.min(...extents.map((part) => part.top));
  const bottom = Math.max(...extents.map((part) => part.bottom));
  const clampUnits = (length: number) => Math.min(height, Math.max(0, length));
  const painted =
    extents.length === 0
      ? { bottom: height, top: 0 }
      : {
          bottom: clampUnits(Math.ceil(bottom / unit - 1e-6)),
          top: clampUnits(Math.floor(top / unit + 1e-6)),
        };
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
  return {
    ink,
    ...(label === undefined ? {} : { labelInkTopPx: label.top - contentTop }),
    painted: { bottom: Math.max(painted.bottom, painted.top), top: painted.top },
    ...(valueShown ? { valueHeight: frameBox(axes, row.value).height / unit } : {}),
  };
}
