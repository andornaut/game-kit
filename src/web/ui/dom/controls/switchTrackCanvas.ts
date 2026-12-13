import { opaqueBounds } from "../../../../opaqueBounds.ts";
import type { Rect } from "../../../../rect.ts";

// A CSS colour must resolve in the canvas. Assigning an invalid colour leaves fillStyle unchanged.
export function canvasColour(context: CanvasRenderingContext2D, colour: string): boolean {
  context.fillStyle = "#000000";
  context.fillStyle = colour;
  const first = context.fillStyle;
  context.fillStyle = "#ffffff";
  context.fillStyle = colour;
  return context.fillStyle === first;
}

export function contrastBounds(backdrop: ArrayLike<number>, { data, height, width }: ImageData) {
  return opaqueBounds(width, height, (x, y) => {
    const i = (y * width + x) * 4;
    const alpha = data[i + 3]! / 255;
    // Use the same contrast threshold for both halves, before compositing onto the live row.
    return (
      Math.max(
        Math.abs(data[i]! - backdrop[0]!),
        Math.abs(data[i + 1]! - backdrop[1]!),
        Math.abs(data[i + 2]! - backdrop[2]!),
      ) *
        alpha >
      16
    );
  });
}

// Draw the active stock SVG's authored geometry with its computed colours. The SVG's default
// xMidYMid meet also applies when the projected track box is a little wider or taller than 2:1.
export function paintStockSwitch(
  context: CanvasRenderingContext2D,
  view: Window,
  box: Rect,
  checked: boolean,
  glyph: SVGSVGElement,
): boolean {
  const part = glyph.querySelector(`[data-ui-switch-state="${checked ? "on" : "off"}"]`);
  const track = part?.querySelector("rect");
  const knob = part?.querySelector("circle");
  if (
    glyph.childElementCount !== 2 ||
    part == null ||
    part.childElementCount !== 2 ||
    track == null ||
    knob == null
  ) {
    return false;
  }
  for (const element of [glyph, part, track, knob]) {
    const style = view.getComputedStyle(element);
    if (
      style.display === "none" ||
      style.visibility !== "visible" ||
      style.opacity !== "1" ||
      style.filter !== "none" ||
      style.transform !== "none" ||
      style.stroke !== "none" ||
      style.clipPath !== "none" ||
      style.maskImage !== "none"
    ) {
      return false;
    }
  }
  const viewport = glyph.viewBox.baseVal;
  const scale = Math.min(box.width / viewport.width, box.height / viewport.height);
  if (!(scale > 0 && Number.isFinite(scale))) {
    return false;
  }
  context.save();
  context.translate(
    box.x + (box.width - scale * viewport.width) / 2,
    box.y + (box.height - scale * viewport.height) / 2,
  );
  context.scale(scale, scale);
  context.translate(-viewport.x, -viewport.y);
  const trackStyle = view.getComputedStyle(track);
  const knobStyle = view.getComputedStyle(knob);
  if (!canvasColour(context, trackStyle.fill)) {
    context.restore();
    return false;
  }
  context.globalAlpha = Number(trackStyle.fillOpacity);
  context.beginPath();
  context.roundRect(
    track.x.baseVal.value,
    track.y.baseVal.value,
    track.width.baseVal.value,
    track.height.baseVal.value,
    track.rx.baseVal.value,
  );
  context.fill();
  if (!canvasColour(context, knobStyle.fill)) {
    context.restore();
    return false;
  }
  context.globalAlpha = Number(knobStyle.fillOpacity);
  context.beginPath();
  context.arc(knob.cx.baseVal.value, knob.cy.baseVal.value, knob.r.baseVal.value, 0, 2 * Math.PI);
  context.fill();
  context.restore();
  return true;
}
