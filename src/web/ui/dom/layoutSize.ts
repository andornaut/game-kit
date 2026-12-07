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
