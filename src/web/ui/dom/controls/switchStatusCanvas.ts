import { opaqueBoundsOfRgba } from "../../../../opaqueBounds.ts";
import { FORM_ROW_SPACING } from "../../../../ui/layout/formRow.ts";
import { frameGridOrigin } from "../../../../view/index.ts";
import { frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import { readUnit } from "../viewUnits.ts";

export interface SwitchTrackPaintContext {
  readonly checked: boolean;
  readonly devicePixelRatio: number;
  readonly disabled: boolean;
  readonly forcedColors: boolean;
  // Fractional edges on the signed device grid in frame axes.
  readonly trackEnd: number;
  readonly trackInlineEnd: number;
  readonly trackInlineStart: number;
  readonly trackStart: number;
}

export interface SwitchStatusCanvasOptions {
  // The edge just after the last painted track pixel, on the signed device block grid.
  readonly trackPaintEnd: (context: SwitchTrackPaintContext) => number | undefined;
}

// For aspect-preserved art on a device-aligned track. The default footprint is the stock
// glyph's opaque track in both states and colour modes. Custom art supplies its own footprint.
export function pixelAlignedSwitchTrackEnd(
  { trackEnd, trackInlineEnd, trackInlineStart, trackStart }: SwitchTrackPaintContext,
  { bottom, height, width } = { bottom: 16, height: 16, width: 32 },
): number | undefined {
  // Projected DOM coordinates can differ from a device grid line by float rounding.
  const onGrid = (coordinate: number) => {
    const pixel = Math.round(coordinate);
    return Number.isSafeInteger(pixel) && Math.abs(coordinate - pixel) <= 0.0001;
  };
  if (![trackStart, trackEnd, trackInlineStart, trackInlineEnd].every(onGrid)) {
    return undefined;
  }
  const start = Math.round(trackStart);
  const end = Math.round(trackEnd);
  const blockSize = end - start;
  const inlineSize = Math.round(trackInlineEnd) - Math.round(trackInlineStart);
  if (
    blockSize <= 0 ||
    inlineSize <= 0 ||
    bottom <= 0 ||
    bottom > height ||
    blockSize * width !== inlineSize * height
  ) {
    return undefined;
  }
  const scale = blockSize / height;
  return bottom === height ? end : Number.isInteger(scale) ? start + bottom * scale : undefined;
}

export function switchStatusCanvas(
  options: SwitchStatusCanvasOptions,
  row: HTMLButtonElement,
  stack: HTMLElement,
  track: HTMLElement,
  state: HTMLElement,
) {
  const document = row.ownerDocument;
  const host = document.defaultView;
  // The Canvas must follow layout and state changes. Keep the native word if it cannot.
  if (
    host === null ||
    typeof host.ResizeObserver !== "function" ||
    typeof host.MutationObserver !== "function" ||
    typeof host.requestAnimationFrame !== "function" ||
    typeof host.cancelAnimationFrame !== "function"
  ) {
    return { dispose() {}, refresh: () => false, schedule() {} };
  }
  const view = host;
  const colours = view.matchMedia?.("(forced-colors: active)");
  const fonts = document.fonts;
  const canvas = document.createElement("canvas");
  const scratch = document.createElement("canvas");
  canvas.className = "ui-form-switch-status-canvas";
  canvas.setAttribute("aria-hidden", "true");
  fallback();
  stack.dataset.uiFormSwitchCanvas = "";
  stack.append(canvas);

  function fallback(): void {
    canvas.hidden = true;
    // Game styles can set display on every canvas, overriding the browser’s hidden rule.
    canvas.style.display = "none";
    state.removeAttribute("data-ui-form-status-painted");
  }

  function paint(): boolean {
    const text = state.textContent;
    if (
      !row.isConnected ||
      state.hidden ||
      !text ||
      (view.visualViewport?.scale !== undefined && view.visualViewport.scale !== 1)
    ) {
      return false;
    }
    const style = view.getComputedStyle(state);
    if (
      style.visibility !== "visible" ||
      (style.writingMode && style.writingMode !== "horizontal-tb")
    ) {
      return false;
    }
    const ratio = view.devicePixelRatio;
    const axes = readFrameAxes(document);
    const origin = frameGridOrigin(axes.turn, axes.frame);
    const stackBox = frameBox(axes, stack);
    const stateBox = frameBox(axes, state);
    const rowBox = frameBox(axes, row);
    const trackBox = frameBox(axes, track);
    const trackStart = (origin.y + trackBox.y) * ratio;
    const trackEnd = (origin.y + trackBox.y + trackBox.height) * ratio;
    if (!(trackBox.height > 0 && stateBox.width > 0 && stateBox.height > 0 && ratio > 0)) {
      return false;
    }
    const edge = options.trackPaintEnd({
      checked: row.getAttribute("aria-checked") === "true",
      devicePixelRatio: ratio,
      disabled: row.disabled || row.getAttribute("aria-disabled") === "true",
      forcedColors: colours?.matches === true,
      trackEnd,
      trackInlineEnd: (origin.x + trackBox.x + trackBox.width) * ratio,
      trackInlineStart: (origin.x + trackBox.x) * ratio,
      trackStart,
    });
    if (edge === undefined || !Number.isSafeInteger(edge) || edge <= trackStart) {
      return false;
    }
    const context = scratch.getContext("2d", { willReadFrequently: true });
    const output = canvas.getContext("2d");
    if (context === null || output === null || context.isContextLost() || output.isContextLost()) {
      return false;
    }
    const fontSize = Number.parseFloat(style.fontSize) * ratio;
    const font = `${style.fontStyle} ${style.fontWeight} ${fontSize}px ${style.fontFamily}`;
    const setFont = () => {
      context.font = font;
      context.textAlign = "left";
      context.direction = style.direction === "rtl" ? "rtl" : "ltr";
      context.letterSpacing =
        style.letterSpacing === "normal"
          ? "0px"
          : `${Number.parseFloat(style.letterSpacing) * ratio}px`;
    };
    if (fonts?.check?.(font, text) === false) {
      return false;
    }
    setFont();
    const metrics = context.measureText(text);
    const left = Math.ceil(metrics.actualBoundingBoxLeft) + 2;
    const baseline = Math.ceil(metrics.actualBoundingBoxAscent) + 2;
    const width = left + Math.ceil(metrics.actualBoundingBoxRight) + 2;
    const height = baseline + Math.ceil(metrics.actualBoundingBoxDescent) + 2;
    if (!(
      width > 0 &&
      height > 0 &&
      width <= rowBox.width * ratio + 4 &&
      height <= rowBox.height * ratio + 4 &&
      width * height <= 1_048_576
    )) {
      return false;
    }
    scratch.width = width;
    scratch.height = height;
    setFont();
    context.fillStyle = style.color;
    context.fillText(text, left, baseline);
    const ink = opaqueBoundsOfRgba(width, height, context.getImageData(0, 0, width, height).data);
    if (ink === undefined) {
      return false;
    }
    const w = ink.right - ink.left;
    const h = ink.bottom - ink.top;
    const rtl = style.direction === "rtl";
    const align = style.textAlign;
    const anchor = (origin.x + stateBox.x) * ratio;
    const space = stateBox.width * ratio - w;
    const alignedX = Math.round(
      anchor +
        (align === "center"
          ? space / 2
          : align === "right" || (align === "end" && !rtl) || (align === "start" && rtl)
            ? space
            : 0),
    );
    const y = edge + Math.round(FORM_ROW_SPACING.pairGap * readUnit(row) * ratio);
    const minX = Math.ceil((origin.x + rowBox.x) * ratio);
    const maxX = Math.floor((origin.x + rowBox.x + rowBox.width) * ratio) - w;
    const x = Math.min(Math.max(alignedX, minX), maxX);
    if (minX > maxX || Math.abs(x - alignedX) > 1) {
      return false;
    }
    const localY = y / ratio - origin.y;
    if (localY < rowBox.y || localY + h / ratio > rowBox.y + rowBox.height) {
      return false;
    }

    // A turned layer can snap a half-CSS-pixel canvas edge before compositing.
    // Align the backing box to both grids where they share an edge. Place ink within it.
    const cssStep = [1, 2, 3, 4, 5, 8, 16].find((step) => Number.isInteger(step * ratio));
    const backingStep = cssStep === undefined ? 1 : cssStep * ratio;
    const backingX = Math.floor(x / backingStep) * backingStep;
    const backingY = Math.floor(y / backingStep) * backingStep;
    const backingWidth = Math.ceil((x - backingX + w) / backingStep) * backingStep;
    const backingHeight = Math.ceil((y - backingY + h) / backingStep) * backingStep;
    canvas.width = backingWidth;
    canvas.height = backingHeight;
    canvas.style.left = `${backingX / ratio - origin.x - stackBox.x}px`;
    canvas.style.top = `${backingY / ratio - origin.y - stackBox.y}px`;
    canvas.style.width = `${backingWidth / ratio}px`;
    canvas.style.height = `${backingHeight / ratio}px`;
    canvas.hidden = false;
    canvas.style.removeProperty("display");
    const box = frameBox(axes, canvas);
    const near = (css: number, device: number) => Math.abs(css * ratio - device) < 0.125;
    if (
      !near(origin.x + box.x, backingX) ||
      !near(origin.y + box.y, backingY) ||
      !near(box.width, backingWidth) ||
      !near(box.height, backingHeight)
    ) {
      return false;
    }
    output.drawImage(scratch, ink.left, ink.top, w, h, x - backingX, y - backingY, w, h);
    state.setAttribute("data-ui-form-status-painted", "");
    return true;
  }

  function refresh(): boolean {
    fallback();
    try {
      if (paint()) {
        return true;
      }
    } catch {
      // A lost or unreadable canvas leaves the state text visible.
    }
    fallback();
    return false;
  }

  let pending = 0;
  function schedule(): void {
    if (pending === 0) {
      pending = view.requestAnimationFrame(() => {
        pending = 0;
        refresh();
      });
    }
  }
  const changes = new view.MutationObserver(schedule);
  changes.observe(row, {
    attributeFilter: ["aria-checked", "aria-disabled", "data-ui-pressed", "disabled"],
  });
  changes.observe(state, {
    attributeFilter: ["hidden"],
    characterData: true,
    childList: true,
    subtree: true,
  });
  const sizes = new view.ResizeObserver(schedule);
  sizes.observe(row);
  sizes.observe(state);
  sizes.observe(track);
  colours?.addEventListener?.("change", schedule);
  view.addEventListener("resize", schedule);
  view.visualViewport?.addEventListener("resize", schedule);
  fonts?.addEventListener?.("loadingdone", schedule);
  canvas.addEventListener("contextlost", fallback);
  canvas.addEventListener("contextrestored", schedule);
  schedule();
  return {
    dispose() {
      changes.disconnect();
      sizes.disconnect();
      view.cancelAnimationFrame(pending);
      colours?.removeEventListener?.("change", schedule);
      view.removeEventListener("resize", schedule);
      view.visualViewport?.removeEventListener("resize", schedule);
      fonts?.removeEventListener?.("loadingdone", schedule);
      canvas.removeEventListener("contextlost", fallback);
      canvas.removeEventListener("contextrestored", schedule);
      fallback();
      canvas.remove();
      delete stack.dataset.uiFormSwitchCanvas;
    },
    refresh,
    schedule,
  };
}
