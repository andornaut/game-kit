import { opaqueBoundsOfRgba } from "../../../../opaqueBounds.ts";
import { FORM_ROW_ATTRIBUTES, FORM_ROW_SPACING } from "../../../../ui/layout/formRow.ts";
import { frameGridOrigin } from "../../../../view/index.ts";
import { frameBox, readFrameAxes } from "../../../view/dom/index.ts";
import { readUnit } from "../viewUnits.ts";
import { canvasColour, contrastBounds, paintStockSwitch } from "./switchTrackCanvas.ts";

interface SwitchStatusPaintState {
  readonly checked: boolean;
  readonly disabled: boolean;
  readonly focused: boolean;
  readonly forcedColors: boolean;
  readonly pressed: boolean;
}

export interface SwitchStatusCanvasOptions {
  // The opaque effective colour behind both parts. Omit the colour for a backdrop whose
  // contrast cannot be represented by one colour.
  readonly backdrop: (state: SwitchStatusPaintState) => string | undefined;
  // For art-backed tracks, the displayed variant sized to fill the existing track box.
  // Leave out this callback for the Kit's stock glyph.
  readonly trackImage?: (state: SwitchStatusPaintState) => HTMLImageElement | undefined;
}

export function switchStatusCanvas(
  options: SwitchStatusCanvasOptions,
  row: HTMLButtonElement,
  stack: HTMLElement,
  track: HTMLElement,
  state: HTMLElement,
  stockGlyph: SVGSVGElement | undefined,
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
    return { dispose() {}, refresh: () => false, schedule() {}, scheduleLayout() {} };
  }
  const view = host;
  const colours = view.matchMedia?.("(forced-colors: active)");
  const fonts = document.fonts;
  const canvas = document.createElement("canvas");
  const scratch = document.createElement("canvas");
  const trackRaster = document.createElement("canvas");
  let image: HTMLImageElement | undefined;
  let disposed = false;
  canvas.className = "ui-form-switch-status-canvas";
  canvas.setAttribute("aria-hidden", "true");
  fallback();
  stack.dataset.uiFormSwitchCanvas = "";
  stack.append(canvas);

  function fallback(): void {
    // This decorative canvas does not affect row layout. Changing its hidden attribute
    // would cause the form refit observer to schedule another paint.
    canvas.style.display = "none";
    state.removeAttribute("data-ui-form-status-painted");
    track.removeAttribute("data-ui-form-track-painted");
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
    if (!(
      trackBox.height > 0 &&
      trackBox.width > 0 &&
      stateBox.width > 0 &&
      stateBox.height > 0 &&
      Number.isFinite(ratio) &&
      ratio > 0
    )) {
      return false;
    }
    const appearance = {
      checked: row.getAttribute("aria-checked") === "true",
      disabled: row.disabled || row.getAttribute("aria-disabled") === "true",
      focused: row.matches(":focus"),
      forcedColors: colours?.matches === true,
      pressed: row.hasAttribute("data-ui-pressed") || row.matches(":active"),
    };
    const backdrop = options.backdrop(appearance);
    const currentImage = options.trackImage?.(appearance);
    watchImage(currentImage);
    const context = scratch.getContext("2d", { willReadFrequently: true });
    const output = canvas.getContext("2d");
    const raster = trackRaster.getContext("2d", { willReadFrequently: true });
    if (
      backdrop === undefined ||
      context === null ||
      output === null ||
      raster === null ||
      context.isContextLost() ||
      output.isContextLost() ||
      raster.isContextLost()
    ) {
      return false;
    }
    // Resolve the supplied backdrop in the same colour space as the two rasters.
    scratch.width = scratch.height = 1;
    if (!canvasColour(context, backdrop)) {
      return false;
    }
    context.fillRect(0, 0, 1, 1);
    const paper = context.getImageData(0, 0, 1, 1).data;
    if (paper[3] !== 255) {
      return false;
    }

    const trackStyle = view.getComputedStyle(track);
    if (
      trackStyle.visibility !== "visible" ||
      trackStyle.display === "none" ||
      trackStyle.opacity !== "1" ||
      trackStyle.filter !== "none" ||
      trackStyle.maskImage !== "none" ||
      trackStyle.clipPath !== "none" ||
      trackStyle.transform !== "none"
    ) {
      return false;
    }
    const trackX = (origin.x + trackBox.x) * ratio;
    const trackY = (origin.y + trackBox.y) * ratio;
    const trackLeft = Math.floor(trackX);
    const trackTop = Math.floor(trackY);
    const trackWidth = trackBox.width * ratio;
    const trackHeight = trackBox.height * ratio;
    const rasterWidth = Math.ceil(trackX - trackLeft + trackWidth);
    const rasterHeight = Math.ceil(trackY - trackTop + trackHeight);
    if (rasterWidth * rasterHeight > 1_048_576) {
      return false;
    }
    trackRaster.width = rasterWidth;
    trackRaster.height = rasterHeight;
    const trackPixels = {
      height: trackHeight,
      width: trackWidth,
      x: trackX - trackLeft,
      y: trackY - trackTop,
    };
    if (options.trackImage !== undefined) {
      if (currentImage === undefined || !currentImage.complete || currentImage.naturalWidth === 0) {
        return false;
      }
      raster.imageSmoothingEnabled = !["pixelated", "crisp-edges"].includes(
        trackStyle.imageRendering,
      );
      raster.drawImage(currentImage, trackPixels.x, trackPixels.y, trackWidth, trackHeight);
    } else if (
      stockGlyph === undefined ||
      trackStyle.backgroundImage !== "none" ||
      !trackStyle.backgroundColor.endsWith(", 0)") ||
      !paintStockSwitch(raster, view, trackPixels, appearance.checked, stockGlyph)
    ) {
      return false;
    }
    const trackPaint = raster.getImageData(0, 0, trackRaster.width, trackRaster.height);
    const trackInk = opaqueBoundsOfRgba(trackPaint.width, trackPaint.height, trackPaint.data);
    const trackContrast = contrastBounds(paper, trackPaint);
    if (trackInk === undefined || trackContrast === undefined) {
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
    if (!canvasColour(context, style.color)) {
      return false;
    }
    context.fillText(text, left, baseline);
    const statePaint = context.getImageData(0, 0, width, height);
    const ink = opaqueBoundsOfRgba(width, height, statePaint.data);
    const stateContrast = contrastBounds(paper, statePaint);
    if (ink === undefined || stateContrast === undefined) {
      return false;
    }
    const w = ink.right - ink.left;
    const h = ink.bottom - ink.top;
    const rtl = style.direction === "rtl";
    const align = style.textAlign;
    const anchor = (origin.x + stateBox.x) * ratio;
    const space = stateBox.width * ratio - w;
    // End-placed form rows align the word's ink with the switch's ink. The native
    // word box can include a bearing or be a transparent carrier for a game's text.
    const endPlaced =
      row.closest(".ui-form-rows")?.getAttribute(FORM_ROW_ATTRIBUTES.state) === "end";
    const alignedX = endPlaced
      ? trackLeft + trackInk.right - w
      : Math.round(
          anchor +
            (align === "center"
              ? space / 2
              : align === "right" || (align === "end" && !rtl) || (align === "start" && rtl)
                ? space
                : 0),
        );
    const y =
      trackTop +
      trackContrast.bottom +
      Math.round(FORM_ROW_SPACING.pairGap * readUnit(row) * ratio) -
      (stateContrast.top - ink.top);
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
    const backingX = Math.floor(Math.min(x, trackLeft + trackInk.left) / backingStep) * backingStep;
    const backingY = Math.floor(Math.min(y, trackTop + trackInk.top) / backingStep) * backingStep;
    const right = Math.max(x + w, trackLeft + trackInk.right);
    const bottom = Math.max(y + h, trackTop + trackInk.bottom);
    const backingWidth = Math.ceil((right - backingX) / backingStep) * backingStep;
    const backingHeight = Math.ceil((bottom - backingY) / backingStep) * backingStep;
    if (backingWidth * backingHeight > 1_048_576) {
      return false;
    }
    canvas.width = backingWidth;
    canvas.height = backingHeight;
    const leftCss = backingX / ratio - origin.x - stackBox.x;
    const topCss = backingY / ratio - origin.y - stackBox.y;
    const placeBacking = (scale: number) => {
      canvas.style.left = `${leftCss / scale}px`;
      canvas.style.top = `${topCss / scale}px`;
      canvas.style.width = `${backingWidth / ratio / scale}px`;
      canvas.style.height = `${backingHeight / ratio / scale}px`;
    };
    placeBacking(1);
    canvas.style.removeProperty("display");
    let box = frameBox(axes, canvas);
    const near = (css: number, device: number) => Math.abs(css * ratio - device) < 0.125;
    const aligned = () =>
      near(origin.x + box.x, backingX) &&
      near(origin.y + box.y, backingY) &&
      near(box.width, backingWidth) &&
      near(box.height, backingHeight);
    if (!aligned()) {
      // A uniformly scaled ancestor scales local insets and dimensions together.
      // Verify that mapping before inverting it, then recheck all four device quantities.
      const scale = (box.width * ratio) / backingWidth;
      if (
        canvas.offsetParent !== stack ||
        !(scale > 0 && Number.isFinite(scale)) ||
        !near(box.height, backingHeight * scale) ||
        !near(box.x - stackBox.x, leftCss * ratio * scale) ||
        !near(box.y - stackBox.y, topCss * ratio * scale)
      ) {
        return false;
      }
      placeBacking(scale);
      box = frameBox(axes, canvas);
      if (!aligned()) {
        return false;
      }
    }
    output.drawImage(trackRaster, trackLeft - backingX, trackTop - backingY);
    output.drawImage(scratch, ink.left, ink.top, w, h, x - backingX, y - backingY, w, h);
    track.setAttribute("data-ui-form-track-painted", "");
    state.setAttribute("data-ui-form-status-painted", "");
    return (
      view.getComputedStyle(track).opacity === "0" &&
      view.getComputedStyle(state).visibility === "hidden"
    );
  }

  let pending = 0;
  let layoutDirty = false;
  let layoutQueued = false;

  function refresh(): boolean {
    if (disposed) {
      return false;
    }
    fallback();
    try {
      if (paint()) {
        layoutDirty = false;
        return true;
      }
    } catch {
      // A lost or unreadable canvas leaves the state text visible.
    }
    fallback();
    return false;
  }

  function schedule(): void {
    if (!disposed && pending === 0) {
      pending = view.requestAnimationFrame(() => {
        pending = 0;
        refresh();
      });
    }
  }
  // Placement and ink-spacing writes are synchronous, including inside refit callbacks.
  // Paint after that batch returns, with the frame retry still available on a failed paint.
  function scheduleLayout(): void {
    if (disposed) {
      return;
    }
    layoutDirty = true;
    if (!layoutQueued) {
      layoutQueued = true;
      queueMicrotask(() => {
        layoutQueued = false;
        if (!disposed && layoutDirty) {
          layoutDirty = false;
          if (!refresh()) {
            schedule();
          }
        }
      });
    }
  }

  function watchImage(next: HTMLImageElement | undefined): void {
    if (image !== next) {
      image?.removeEventListener("load", schedule);
      image?.removeEventListener("error", schedule);
      image = next;
      image?.addEventListener("load", schedule);
      image?.addEventListener("error", schedule);
    }
  }
  const rowEvents = [
    "focusin",
    "focusout",
    "pointerenter",
    "pointerleave",
    "pointerdown",
    "pointerup",
  ] as const;
  for (const event of rowEvents) {
    row.addEventListener(event, schedule);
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
      disposed = true;
      watchImage(undefined);
      for (const event of rowEvents) {
        row.removeEventListener(event, schedule);
      }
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
    scheduleLayout,
  };
}
