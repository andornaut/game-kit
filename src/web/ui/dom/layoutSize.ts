const pixels = (value: string): number => (value.endsWith("px") ? Number.parseFloat(value) : 0);

// The resolved border box in layout CSS px. Client rects only establish whether the element has
// a layout box. Transforms on the element or its ancestors can change their dimensions.
export function layoutBorderBoxSize(element: HTMLElement): {
  readonly height: number;
  readonly width: number;
} {
  const view = element.ownerDocument.defaultView;
  if (view === null || element.getClientRects().length === 0) {
    return { height: 0, width: 0 };
  }
  const style = view.getComputedStyle(element);
  let height = pixels(style.height);
  let width = pixels(style.width);
  if (style.boxSizing !== "border-box") {
    height +=
      pixels(style.paddingTop) +
      pixels(style.paddingBottom) +
      pixels(style.borderTopWidth) +
      pixels(style.borderBottomWidth);
    width +=
      pixels(style.paddingLeft) +
      pixels(style.paddingRight) +
      pixels(style.borderLeftWidth) +
      pixels(style.borderRightWidth);
  }
  return { height, width };
}

// Layout resolves lengths to fractions of a CSS px (1/64 in Chromium), so a box sized to whole
// units can measure a fraction short of them; this allowance keeps such a box's last unit.
const ROOM_ALLOWANCE = 1 / 16;

// The room across element in whole base px at unit, rounded down: its layout border box width
// (layoutBorderBoxSize) less its borders and any classic scroll track, and less its padding for
// "content", so a box sized to a face's whole units holds that face at a non-integer unit too. A
// scroll track is offsetWidth less clientWidth and the borders; both are whole px, so a difference
// under 2 is rounding, not a track. Zero while element has no layout box.
export function layoutRoom(box: "content" | "padding", unit: number, element: HTMLElement): number {
  const { width } = layoutBorderBoxSize(element);
  if (width === 0) {
    return 0;
  }
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  const border = pixels(style.borderLeftWidth) + pixels(style.borderRightWidth);
  const track = Math.round(element.offsetWidth - element.clientWidth - border);
  const padding = box === "content" ? pixels(style.paddingLeft) + pixels(style.paddingRight) : 0;
  const inner = width - border - (track >= 2 ? track : 0) - padding;
  return Math.max(0, Math.floor((inner + ROOM_ALLOWANCE) / unit));
}
