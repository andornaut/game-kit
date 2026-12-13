import { FORM_ROW_SPACING } from "../../../../ui/layout/formRow.ts";
import { frameGridOrigin } from "../../../../view/index.ts";
import { frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import { readUnit } from "../viewUnits.ts";

export interface SwitchStatusCanvasOptions {
  // Return the trailing edge of the last painted track pixel in frame block coordinates
  // on the signed device grid (page y, -page x at 90°, page x at -90°).
  // The art owner supplies this measurement for its current track and rasterisation.
  readonly trackPaintEnd: (context: {
    readonly checked: boolean;
    readonly devicePixelRatio: number;
    readonly trackStart: number;
    readonly trackEnd: number;
  }) => number | undefined;
}

export function switchStatusCanvas(
  options: SwitchStatusCanvasOptions,
  row: HTMLButtonElement,
  stack: HTMLElement,
  track: HTMLElement,
  state: HTMLElement,
) {
  const document = row.ownerDocument;
  const view = document.defaultView!;
  const canvas = document.createElement("canvas");
  const scratch = document.createElement("canvas");
  canvas.className = "ui-form-switch-status-canvas";
  canvas.setAttribute("aria-hidden", "true");
  canvas.hidden = true;
  stack.dataset.uiFormSwitchCanvas = "";
  stack.append(canvas);

  function fallback(): void {
    canvas.hidden = true;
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
      trackEnd,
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
    if (!document.fonts.check(font, text)) {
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
    const pixels = context.getImageData(0, 0, width, height).data;
    let x0 = width;
    let x1 = 0;
    let y0 = height;
    let y1 = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3] !== 0) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y + 1);
        }
      }
    }
    if (x1 <= x0 || y1 <= y0) {
      return false;
    }
    const w = x1 - x0;
    const h = y1 - y0;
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
    output.drawImage(scratch, x0, y0, w, h, x - backingX, y - backingY, w, h);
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
  const colours = view.matchMedia("(forced-colors: active)");
  colours.addEventListener("change", schedule);
  view.addEventListener("resize", schedule);
  view.visualViewport?.addEventListener("resize", schedule);
  document.fonts.addEventListener("loadingdone", schedule);
  canvas.addEventListener("contextlost", fallback);
  canvas.addEventListener("contextrestored", schedule);
  schedule();
  return {
    dispose() {
      changes.disconnect();
      sizes.disconnect();
      view.cancelAnimationFrame(pending);
      colours.removeEventListener("change", schedule);
      view.removeEventListener("resize", schedule);
      view.visualViewport?.removeEventListener("resize", schedule);
      document.fonts.removeEventListener("loadingdone", schedule);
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
