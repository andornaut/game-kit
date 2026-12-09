// HTML UI art decoded before it shows. A browser requests a CSS url() or background-image only
// when it first paints the rule, so art in a layer shown at once arrives after the layer. The
// image cache requests and decodes the art ahead, during boot, and keeps each image referenced so
// the decoded image stays in memory for that paint. revealWhenDecoded holds a layer hidden until
// its art has decoded, so what lies beneath keeps showing. Both set attributes only; ui.css hides
// a layer that carries data-ui-pending.

export const PENDING_ATTRIBUTE = "data-ui-pending";

export interface ImageCache {
  // Settles once every url has decoded or failed, retaining each one not yet retained. It never
  // rejects.
  decoded(urls: readonly string[]): Promise<void>;
  // Requests and decodes each url not yet retained, and keeps its image for the cache's life.
  retain(urls: readonly string[]): void;
}

export interface Reveal {
  // Shows the layer at once by removing data-ui-pending and settles revealed false. It does
  // nothing once revealed has settled.
  cancel(): void;
  // True once the layer is shown after its images settle; false when cancelled first, or
  // superseded by a later reveal on the same layer.
  readonly revealed: Promise<boolean>;
}

interface Retained {
  // Referenced for the cache's life, so the decoded image stays in memory.
  readonly image: HTMLImageElement;
  readonly settled: Promise<void>;
}

const ignore = () => undefined;

function beginDecode(document: Document, url: string) {
  const image = document.createElement("img");
  image.src = url;
  return { decoded: image.decode(), image };
}

// Each loader owns the images it creates in this document. Requests for the same URL string
// share a promise. A failed decode rejects with its original error and the next request retries.
export function createDecodedImageCache(
  document: Document,
): (url: string) => Promise<HTMLImageElement> {
  const retained = new Map<string, Promise<HTMLImageElement>>();
  return (url) => {
    const existing = retained.get(url);
    if (existing !== undefined) {
      return existing;
    }
    try {
      const { decoded, image } = beginDecode(document, url);
      const request = decoded.then(
        () => image,
        (error: unknown) => {
          retained.delete(url);
          throw error;
        },
      );
      retained.set(url, request);
      return request;
    } catch (error) {
      return Promise.reject(error);
    }
  };
}

// The image cache for document's art. URLs are deduplicated as given, so each must be the one the
// CSS resolves to.
export function createImageCache(document: Document): ImageCache {
  const retained = new Map<string, Retained>();
  const settle = (url: string): Promise<void> => {
    let entry = retained.get(url);
    if (entry === undefined) {
      const { decoded, image } = beginDecode(document, url);
      entry = { image, settled: decoded.then(ignore, ignore) };
      retained.set(url, entry);
    }
    return entry.settled;
  };
  return {
    decoded: (urls) => Promise.all(urls.map(settle)).then(ignore),
    retain(urls) {
      urls.forEach(settle);
    },
  };
}

export interface CssImage {
  readonly url: string;
  // The <img> the url came from, with images: true.
  readonly image?: HTMLImageElement;
}

export interface CssImageOptions {
  // Reads computed styles. The default is root's window; without getComputedStyle each element's
  // own inline style is read instead.
  readonly view?: Pick<Window, "getComputedStyle">;
  // The image properties read, in this order on each element. Default ["backgroundImage"].
  readonly properties?: readonly ("backgroundImage" | "borderImageSource")[];
  // List each <img>'s currentSrc, or src when that is empty, with the element, first, in document
  // order and without deduplication. Default false.
  readonly images?: boolean;
  // "skip" passes over an element inside [hidden], or whose own computed display is none or
  // visibility hidden; its descendants are still read. Default "include", for art read before a
  // reveal.
  readonly hidden?: "include" | "skip";
  // Pass over an element that matches this selector or lies inside one.
  readonly exclude?: string;
  // Resolve each url() against this base to an absolute URL. Default: the string as computed,
  // which matches the image cache keys.
  readonly baseURI?: string;
}

const CSS_URL = /url\(["']?([^"')]+)["']?\)/g;

// The art root and every element in it draw, in document order: each url() in a layered value,
// deduplicated, with no scheme filter, so blob: art is included.
export function cssImageUrls(options: CssImageOptions, root: Element): CssImage[] {
  const view = options.view ?? root.ownerDocument.defaultView;
  const properties = options.properties ?? ["backgroundImage"];
  const skipped = [options.hidden === "skip" ? "[hidden]" : undefined, options.exclude]
    .filter((selector) => selector !== undefined)
    .join(", ");
  const images: CssImage[] = [];
  const urls = new Set<string>();
  for (const element of [root, ...root.querySelectorAll("*")]) {
    if (skipped !== "" && element.closest(skipped) !== null) {
      continue;
    }
    const computed = view?.getComputedStyle?.(element);
    if (
      options.hidden === "skip" &&
      (computed?.display === "none" || computed?.visibility === "hidden")
    ) {
      continue;
    }
    if (options.images === true && element.tagName === "IMG") {
      const image = element as HTMLImageElement;
      const url = image.currentSrc || image.src;
      if (url) {
        images.push({ image, url });
      }
    }
    const inline = (element as Partial<ElementCSSInlineStyle>).style;
    for (const property of properties) {
      const value = computed?.[property] ?? inline?.[property] ?? "";
      for (const match of value.matchAll(CSS_URL)) {
        const url = match[1]!;
        urls.add(options.baseURI === undefined ? url : new URL(url, options.baseURI).href);
      }
    }
  }
  return [...images, ...[...urls].map((url) => ({ url }))];
}

const pending = new WeakMap<Element, () => void>();

// Sets data-ui-pending on layer at once, until urls (or the list a promise of them resolves to)
// have all settled in cache, then removes it. A rejected promise counts as settled, so the layer
// shows. A reveal already pending on layer is cancelled first. There is no timeout: a promise or
// request that never settles keeps layer hidden, so the caller keeps a fallback view drawing until
// the reveal.
export function revealWhenDecoded(
  cache: ImageCache,
  urls: readonly string[] | Promise<readonly string[]>,
  layer: Element,
): Reveal {
  pending.get(layer)?.();
  let resolve: (shown: boolean) => void = ignore;
  const revealed = new Promise<boolean>((settle) => {
    resolve = settle;
  });
  let open = true;
  const finish = (shown: boolean) => {
    if (!open) {
      return;
    }
    open = false;
    if (pending.get(layer) === cancel) {
      pending.delete(layer);
    }
    layer.removeAttribute(PENDING_ATTRIBUTE);
    resolve(shown);
  };
  const cancel = () => finish(false);
  pending.set(layer, cancel);
  layer.setAttribute(PENDING_ATTRIBUTE, "");
  // A list starts its requests at once; a promised list starts them when it resolves.
  const decoded =
    urls instanceof Promise
      ? urls.then((list) => cache.decoded(list), ignore)
      : cache.decoded(urls);
  void decoded.then(() => finish(true));
  return { cancel, revealed };
}
