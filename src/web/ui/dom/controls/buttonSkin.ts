import { type AsepriteSheet, type AsepriteTag, sheetTags } from "../../../../art/index.ts";
import { hasFiniteFields, isFiniteNumber, isRecord } from "../../../../json.ts";
import type { Rect } from "../../../../rect.ts";
import { remapRgb } from "../../../../rgba.ts";
import type { LayoutValues } from "../layoutProperties.ts";
import { cutFrame, type SliceInsets } from "../sheetFrames.ts";
import { slice } from "../viewUnits.ts";

// Button faces from art-kit sprite sheets, as CSS images. A button sheet holds each state's frames
// side by side and a CSS image takes a whole image, so each tag's first frame is cut into its own
// blob: image and set on a root as a custom property. One skin fetches the manifest, each sheet's
// JSON and PNG, and cuts each frame once for the page, however many roots it is applied to.

export interface ButtonSkinSource {
  // The art-kit sprite manifest's URL. Each sprite's json and png resolve against it.
  readonly manifestUrl: string;
  // The manifest keys of the button sheets.
  readonly sheets: readonly string[];
  // The tag names to cut from each sheet. A tag a sheet lacks sets no property.
  readonly tags: readonly string[];
  // Called with each failure that leaves frames unset: once without a key for a manifest that
  // cannot be read, else once for each sheet, by its key, that the manifest lacks or that cannot
  // be fetched, decoded or cut. Without it a failure is silent.
  readonly onError?: (error: unknown, key?: string) => void;
}

export interface ButtonSkin {
  // Sets each cut frame's property on root and resolves to the blob: URLs set, for
  // imageReady's revealWhenDecoded. It never rejects.
  apply(root: ElementCSSInlineStyle): Promise<readonly string[]>;
  // Each cut frame's blob: URL, keyed by its property, once every sheet is cut or has failed. A
  // failed manifest or sheet contributes nothing. It never rejects.
  readonly frames: Promise<ReadonlyMap<string, string>>;
}

// The custom property a sheet's tag sets.
export function buttonSkinProperty(sheet: string, tag: string): string {
  return `--${sheet}-${tag}`;
}

// An Aseprite frame's place in its sheet, in sheet pixels.
interface FrameRect {
  readonly h: number;
  readonly w: number;
  readonly x: number;
  readonly y: number;
}

interface FramedSheet extends AsepriteSheet {
  readonly frames: Readonly<
    Record<string, { readonly duration: number; readonly frame: FrameRect }>
  >;
}

interface Sprite {
  readonly json: string;
  readonly key: string;
  readonly png: string;
}

const isSprite = (value: unknown): value is Sprite =>
  isRecord(value) &&
  typeof value.json === "string" &&
  typeof value.key === "string" &&
  typeof value.png === "string";

const isTag = (value: unknown): value is AsepriteTag =>
  isRecord(value) &&
  typeof value.direction === "string" &&
  isFiniteNumber(value.from) &&
  typeof value.name === "string" &&
  isFiniteNumber(value.to);

const isFrameRect = (value: unknown): value is FrameRect =>
  hasFiniteFields(["h", "w", "x", "y"], value);

const isFrame = (value: unknown): boolean =>
  isRecord(value) && isFiniteNumber(value.duration) && isFrameRect(value.frame);

const isTags = (value: unknown): boolean =>
  value === undefined || (Array.isArray(value) && value.every(isTag));

// The parsed JSON as an Aseprite hash export with frame rects. Throws on any other shape.
function asSheet(value: unknown): FramedSheet {
  const valid =
    isRecord(value) &&
    isRecord(value.frames) &&
    Object.values(value.frames).every(isFrame) &&
    isRecord(value.meta) &&
    isTags(value.meta.frameTags);
  if (!valid) {
    throw new Error("Not an Aseprite hash export");
  }
  return value as unknown as FramedSheet;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${response.status}`);
  }
  return response.json();
}

async function loadImage(document: Document, url: string): Promise<HTMLImageElement> {
  const image = document.createElement("img");
  image.src = url;
  await image.decode();
  return image;
}

// Each wanted tag's rect: the first frame the tag plays, as aseprite's sheetTags orders it.
// Throws on a tag that names a frame the export lacks.
function tagRects(tags: readonly string[], sheet: FramedSheet): ReadonlyMap<string, Rect> {
  const rects = new Map<string, Rect>();
  for (const [tag, played] of sheetTags(sheet)) {
    const name = played[0]?.frame;
    const frame = name === undefined ? undefined : sheet.frames[name]?.frame;
    if (frame !== undefined && tags.includes(tag)) {
      rects.set(tag, { height: frame.h, width: frame.w, x: frame.x, y: frame.y });
    }
  }
  return rects;
}

// One sheet's cut frames by property. Rejects on any failed fetch, decode, parse or cut, having
// revoked the sheet's frames already cut.
async function cutSheet(
  document: Document,
  tags: readonly string[],
  manifestUrl: string,
  sprite: Sprite,
): Promise<[string, string][]> {
  const [json, image] = await Promise.all([
    fetchJson(new URL(sprite.json, manifestUrl).href),
    loadImage(document, new URL(sprite.png, manifestUrl).href),
  ]);
  const cuts = await Promise.allSettled(
    [...tagRects(tags, asSheet(json))].map(async ([tag, rect]): Promise<[string, string]> => [
      buttonSkinProperty(sprite.key, tag),
      await cutFrame(document, image, rect),
    ]),
  );
  const frames = cuts.flatMap((cut) => (cut.status === "fulfilled" ? [cut.value] : []));
  if (frames.length < cuts.length) {
    // A sheet applies whole or not at all, so the frames it did cut are revoked.
    frames.forEach(([, url]) => URL.revokeObjectURL(url));
    throw new Error(`Unable to cut every frame of ${sprite.key}`);
  }
  return frames;
}

async function buildFrames(
  document: Document,
  source: ButtonSkinSource,
): Promise<ReadonlyMap<string, string>> {
  const manifestUrl = new URL(source.manifestUrl, document.baseURI).href;
  let sprites: Sprite[];
  try {
    const manifest = await fetchJson(manifestUrl);
    const listed = isRecord(manifest) && Array.isArray(manifest.sprites) ? manifest.sprites : [];
    sprites = listed.filter(isSprite);
  } catch (error) {
    source.onError?.(error);
    return new Map();
  }
  const failed = (error: unknown, key: string): [string, string][] => {
    source.onError?.(error, key);
    return [];
  };
  const sheets = await Promise.all(
    source.sheets.map((key) => {
      const sprite = sprites.find((entry) => entry.key === key);
      return sprite === undefined
        ? failed(new Error(`The sprite manifest has no sheet ${key}`), key)
        : cutSheet(document, source.tags, manifestUrl, sprite).catch((error: unknown) =>
            failed(error, key),
          );
    }),
  );
  return new Map(sheets.flat());
}

// The skin for source's sheets. Requests start at once, so the game creates one skin during boot
// and applies it to every root. A failed manifest or sheet is not requested again for this skin;
// a new skin requests everything again. The blob: URLs it sets last for the page and are never
// revoked.
export function createButtonSkin(document: Document, source: ButtonSkinSource): ButtonSkin {
  const frames = buildFrames(document, source).catch(() => new Map<string, string>());
  return {
    async apply(root) {
      const cut = await frames;
      for (const [property, url] of cut) {
        root.style.setProperty(property, `url("${url}")`);
      }
      return [...cut.values()];
    },
    frames,
  };
}

// A frame of an image source the game has already loaded, cut with no second download.
export interface SkinFrame {
  // Names the frame's custom properties, --<name>-*.
  readonly name: string;
  // The frame's rect in source, in source pixels.
  readonly rect: Rect;
  // Nine-slice insets in whole frame pixels. Absent for a whole frame, drawn whole and stretched
  // to its box.
  readonly slice?: SliceInsets;
  readonly source: CanvasImageSource;
}

export interface FrameSkinOptions {
  // A colour (0xrrggbb) under the modal dim. With it, each frame is also cut with every visible
  // pixel's colour remapped, keeping alpha, for the dimmed skin.
  readonly dim?: (colour: number) => number;
}

export interface FrameSkin {
  // The properties for a root, for writeLayoutProperties. Each frame sets --<name>-image. A
  // nine-slice frame adds --<name>-slice (as setNineSlice sets it), --<name>-border (its edges
  // as slice()'s whole CSS px, top right bottom left) and --<name>-top, -right, -bottom and -left
  // (unitless frame pixels).
  readonly lit: LayoutValues;
  // Each frame's --<name>-image cut under dim, for what a modal dims. Empty without dim.
  readonly dimmed: LayoutValues;
  // Every blob: URL cut, lit then dimmed, in frame order, for imageReady to decode ahead.
  readonly urls: readonly string[];
}

// rect of source on a canvas its size, each visible pixel's colour remapped and alpha kept.
function remappedCanvas(
  document: Document,
  remap: (colour: number) => number,
  { rect, source }: SkinFrame,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("No 2D canvas to remap a sheet frame with");
  }
  context.drawImage(source, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  const image = context.getImageData(0, 0, rect.width, rect.height);
  remapRgb({ preserveTransparentRgb: true, remap }, image.data);
  context.putImageData(image, 0, 0);
  return canvas;
}

const urlValue = (url: string) => `url("${url}")`;

// Cuts each frame into its own blob: image, and with dim a dimmed copy, and resolves to the
// skin's properties. The game writes lit on its UI root and dimmed on what a modal dims. The
// URLs last until the caller revokes them. Rejects, before cutting, on an inset that is not a
// whole number, and on a failed cut, having revoked every URL already cut.
export async function cutFrameSkin(
  document: Document,
  options: FrameSkinOptions,
  frames: readonly SkinFrame[],
): Promise<FrameSkin> {
  const edges = frames.map(({ slice: insets }) =>
    insets === undefined
      ? undefined
      : {
          border: [insets.top, insets.right, insets.bottom, insets.left].map(slice).join(" "),
          insets,
        },
  );
  const { dim } = options;
  const cuts = await Promise.allSettled([
    ...frames.map((frame) => cutFrame(document, frame.source, frame.rect)),
    ...(dim === undefined
      ? []
      : frames.map(async (frame) => {
          const canvas = remappedCanvas(document, dim, frame);
          return cutFrame(document, canvas, { ...frame.rect, x: 0, y: 0 });
        })),
  ]);
  const urls = cuts.flatMap((cut) => (cut.status === "fulfilled" ? [cut.value] : []));
  if (urls.length < cuts.length) {
    urls.forEach((url) => URL.revokeObjectURL(url));
    throw new Error("Unable to cut every skin frame");
  }
  const lit: Record<string, number | string> = {};
  const dimmed: Record<string, string> = {};
  frames.forEach(({ name }, index) => {
    lit[`--${name}-image`] = urlValue(urls[index]!);
    if (dim !== undefined) {
      dimmed[`--${name}-image`] = urlValue(urls[frames.length + index]!);
    }
    const edge = edges[index];
    if (edge !== undefined) {
      const { bottom, left, right, top } = edge.insets;
      Object.assign(lit, {
        [`--${name}-border`]: edge.border,
        [`--${name}-bottom`]: bottom,
        [`--${name}-left`]: left,
        [`--${name}-right`]: right,
        [`--${name}-slice`]: `${top} ${right} ${bottom} ${left}`,
        [`--${name}-top`]: top,
      });
    }
  });
  return { dimmed, lit, urls };
}
