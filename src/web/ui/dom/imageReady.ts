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

export interface DecodeDeadline {
  // How long the decode may take, in ms.
  readonly ms: number;
  readonly timers: Pick<Window, "clearTimeout" | "setTimeout">;
}

export interface DecodeImageContext {
  // The element decoded into, which the caller owns: a new one, or one already in the page.
  readonly image: HTMLImageElement;
  // Rejects with a DOMException named TimeoutError once the decode has not settled within ms.
  // The image keeps loading; clearing its src stops it.
  readonly deadline?: DecodeDeadline;
}

// Sets the context's image's src to url and resolves to that image once it has decoded. Rejects
// with decode's own error, and clears the deadline timer once the decode settles.
export async function decodeImage(
  context: DecodeImageContext,
  url: string,
): Promise<HTMLImageElement> {
  const { deadline, image } = context;
  image.src = url;
  if (deadline === undefined) {
    await image.decode();
    return image;
  }
  let timer: number | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = deadline.timers.setTimeout(() => {
      reject(new DOMException(`Decoding ${url} took over ${deadline.ms} ms`, "TimeoutError"));
    }, deadline.ms);
  });
  try {
    await Promise.race([image.decode(), expired]);
    return image;
  } finally {
    deadline.timers.clearTimeout(timer);
  }
}

export interface DecodedImageCache {
  // Resolves to url's decoded image. Requests for the same URL string share a promise. A failed
  // decode rejects with its original error and the next request retries with a new image.
  (url: string): Promise<HTMLImageElement>;
  // url's image at once, starting its request when there is none, for a caller that draws it
  // once complete. A failed request leaves this image as it is and the next call retries.
  image(url: string): HTMLImageElement;
}

interface Requested {
  readonly image: HTMLImageElement;
  readonly request: Promise<HTMLImageElement>;
}

// Each loader owns the images it creates in this document.
export function createDecodedImageCache(document: Document): DecodedImageCache {
  const retained = new Map<string, Requested>();
  const request = (url: string) => {
    let entry = retained.get(url);
    if (entry === undefined) {
      const image = document.createElement("img");
      entry = {
        image,
        request: decodeImage({ image }, url).catch((error: unknown) => {
          retained.delete(url);
          throw error;
        }),
      };
      retained.set(url, entry);
    }
    return entry;
  };
  const load = (url: string) => {
    try {
      return request(url).request;
    } catch (error) {
      return Promise.reject(error);
    }
  };
  return Object.assign(load, {
    image(url: string) {
      const entry = request(url);
      // This caller sees a failure through the element, not the promise.
      void entry.request.catch(ignore);
      return entry.image;
    },
  });
}

// The image cache for document's art. URLs are deduplicated as given, so each must be the one the
// CSS resolves to.
export function createImageCache(document: Document): ImageCache {
  const retained = new Map<string, Retained>();
  const settle = (url: string): Promise<void> => {
    let entry = retained.get(url);
    if (entry === undefined) {
      const image = document.createElement("img");
      entry = { image, settled: decodeImage({ image }, url).then(ignore, ignore) };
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
  // Also read each element's own inline custom properties (--*), after properties, in
  // declaration order: art a skin sets on a root before any element draws it. Default false.
  readonly customProperties?: boolean;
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
    const values = properties.map((property) => computed?.[property] ?? inline?.[property] ?? "");
    if (options.customProperties === true && inline !== undefined) {
      for (const name of Array.from(inline)) {
        if (name.startsWith("--")) {
          values.push(inline.getPropertyValue(name));
        }
      }
    }
    for (const value of values) {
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
