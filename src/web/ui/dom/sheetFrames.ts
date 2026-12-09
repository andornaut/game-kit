import type { Point, Rect } from "../../../rect.ts";
import {
  type SliceInsets,
  type SlicePart,
  slicePartBackground,
} from "../../../ui/layout/nineSlice.ts";

// Sheet frames as CSS images. A packed sheet holds many frames, and CSS border-image and
// background-image take a whole image, so each frame is cut out of the image source the game has
// already loaded into its own blob: image (which a CSP img-src of 'self' blob: allows), with no
// second download. ui.css .ui-frame draws a nine-slice frame from the custom properties set here.

export type { SliceInsets } from "../../../ui/layout/nineSlice.ts";

// Cuts rect, in source pixels, out of source into its own PNG and returns its blob: URL, which the
// caller revokes with URL.revokeObjectURL once nothing shows it. Rejects where the page has no 2D
// canvas or cannot encode it.
export async function cutFrame(
  document: Document,
  source: CanvasImageSource,
  rect: Rect,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("No 2D canvas to cut a sheet frame with");
  }
  context.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, "image/png");
  });
  if (blob === null) {
    throw new Error("Unable to encode a sheet frame");
  }
  return URL.createObjectURL(blob);
}

// Cut frames kept by key, so each is cut once while the page shows it.
export interface FrameCuts {
  // The frame cut under key: cut()'s promise the first time and the same promise after. A cut
  // that rejects is forgotten, so the next request for key cuts it again.
  get(key: string, cut: () => Promise<string>): Promise<string>;
  // Forgets every cut and revokes each blob: URL one resolves to, once nothing shows them.
  clear(): void;
}

// An empty FrameCuts, such as one for the page's lifetime around cutFrame.
export function createFrameCuts(): FrameCuts {
  const cuts = new Map<string, Promise<string>>();
  return {
    clear() {
      for (const cut of cuts.values()) {
        cut.then(URL.revokeObjectURL, () => undefined);
      }
      cuts.clear();
    },
    get(key, cut) {
      const known = cuts.get(key);
      if (known !== undefined) {
        return known;
      }
      const made = cut();
      cuts.set(key, made);
      made.catch(() => {
        if (cuts.get(key) === made) {
          cuts.delete(key);
        }
      });
      return made;
    },
  };
}

// Sets a cut frame on element as --<name>-image (its url()) and --<name>-slice (its insets, as
// border-image-slice numbers), for .ui-frame's --ui-frame-image and --ui-frame-slice to read.
export function setNineSlice(
  name: string,
  frame: { readonly slice: SliceInsets; readonly url: string },
  element: ElementCSSInlineStyle,
): void {
  const { bottom, left, right, top } = frame.slice;
  element.style.setProperty(`--${name}-image`, `url("${frame.url}")`);
  element.style.setProperty(`--${name}-slice`, `${top} ${right} ${bottom} ${left}`);
}

export const NINE_SLICE_PART_CLASS = "ui-nine-slice-part";

// One element per part (ui/layout/nineSlice nineSliceParts) of a frame at frame on the sheet image
// at url, sheet's size: each NINE_SLICE_PART_CLASS, absolutely placed at its box in px and showing
// its part of the art stretched to it (slicePartBackground), for the caller to put in a
// positioned holder in the parts' units, such as a layer scaled to device pixels.
export function nineSliceElements(
  document: Document,
  image: {
    readonly frame: Point;
    readonly sheet: { readonly height: number; readonly width: number };
    readonly url: string;
  },
  parts: readonly SlicePart[],
): HTMLElement[] {
  return parts.map((part) => {
    const element = document.createElement("span");
    element.className = NINE_SLICE_PART_CLASS;
    const { position, size } = slicePartBackground(image, part);
    const { box } = part;
    Object.assign(element.style, {
      backgroundImage: `url("${image.url}")`,
      backgroundPosition: position,
      backgroundSize: size,
      height: `${box.height}px`,
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
    });
    return element;
  });
}
