// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDecodedImageCache,
  createImageCache,
  cssImageUrls,
  decodeImage,
  PENDING_ATTRIBUTE,
  revealWhenDecoded,
} from "./imageReady.ts";

// Each decode waits until the test settles it by its image's src.
let decodes: Map<string, { fail: (error?: Error) => void; finish: () => void }>;
let requested: string[];

beforeEach(() => {
  decodes = new Map();
  requested = [];
  vi.spyOn(HTMLImageElement.prototype, "decode").mockImplementation(function (
    this: HTMLImageElement,
  ) {
    const url = this.getAttribute("src") ?? "";
    requested.push(url);
    return new Promise<void>((resolve, reject) => {
      decodes.set(url, { fail: (error = new Error(url)) => reject(error), finish: resolve });
    });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Whether promise has settled once every pending microtask has run.
const settled = (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(() => true),
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), 0);
    }),
  ]);

const pending = (layer: Element) => layer.hasAttribute(PENDING_ATTRIBUTE);

describe("createImageCache", () => {
  it("requests and decodes each url once, however often it is retained or queried", () => {
    const cache = createImageCache(document);
    cache.retain(["a.png", "a.png", "b.png"]);
    cache.retain(["b.png"]);
    void cache.decoded(["b.png", "c.png", "a.png"]);
    expect(requested).toEqual(["a.png", "b.png", "c.png"]);
  });

  it("settles decoded once every url has decoded or failed, and never rejects", async () => {
    const cache = createImageCache(document);
    cache.retain(["a.png", "b.png"]);
    const decoded = cache.decoded(["a.png", "b.png"]);
    decodes.get("a.png")!.finish();
    const afterOne = await settled(decoded);
    decodes.get("b.png")!.fail();
    expect([afterOne, await settled(decoded)]).toEqual([false, true]);
    await expect(decoded).resolves.toBeUndefined();
    await cache.decoded(["b.png"]);
    expect(requested).toEqual(["a.png", "b.png"]);
  });
});

describe("createDecodedImageCache", () => {
  it("shares an in-flight request and retains its decoded image within the owning document", async () => {
    const load = createDecodedImageCache(document);
    const otherDocument = document.implementation.createHTMLDocument();
    const loadOther = createDecodedImageCache(otherDocument);
    const request = load("sprite.png");
    expect(load("sprite.png")).toBe(request);
    expect(await settled(request)).toBe(false);
    decodes.get("sprite.png")!.finish();
    const image = await request;
    expect(image.ownerDocument).toBe(document);
    expect(await load("sprite.png")).toBe(image);

    const other = loadOther("sprite.png");
    decodes.get("sprite.png")!.finish();
    expect((await other).ownerDocument).toBe(otherDocument);
    expect(await other).not.toBe(image);
    expect(requested).toEqual(["sprite.png", "sprite.png"]);
  });

  it("evicts only the rejected URL and preserves the original error for concurrent callers", async () => {
    const load = createDecodedImageCache(document);
    const kept = load("kept.png");
    const first = load("retry.png");
    const second = load("retry.png");
    const error = new Error("decode failed");
    decodes.get("kept.png")!.finish();
    decodes.get("retry.png")!.fail(error);
    await expect(first).rejects.toBe(error);
    await expect(second).rejects.toBe(error);
    const retry = load("retry.png");
    expect(retry).not.toBe(first);
    decodes.get("retry.png")!.finish();
    expect((await retry).getAttribute("src")).toBe("retry.png");
    expect(load("kept.png")).toBe(kept);
    expect(requested).toEqual(["kept.png", "retry.png", "retry.png"]);
  });

  it("gives a request's image at once, sharing it with the loader and retrying after a failure", async () => {
    const load = createDecodedImageCache(document);
    const image = load.image("jump.png");
    expect(image.getAttribute("src")).toBe("jump.png");
    expect(load.image("jump.png")).toBe(image);
    // An unobserved rejection would fail the run: the image's own request handles it.
    decodes.get("jump.png")!.fail();
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    const retry = load.image("jump.png");
    const request = load("jump.png");
    decodes.get("jump.png")!.finish();
    expect([retry === image, await request]).toEqual([false, retry]);
    expect(requested).toEqual(["jump.png", "jump.png"]);
  });
});

describe("decodeImage", () => {
  it("decodes into the caller's image and resolves to it", async () => {
    const image = document.createElement("img");
    const decoded = decodeImage({ image }, "preview.png");
    expect(image.getAttribute("src")).toBe("preview.png");
    decodes.get("preview.png")!.finish();
    expect(await decoded).toBe(image);
  });

  it("rejects with a TimeoutError at the deadline and clears its timer once settled", async () => {
    vi.useFakeTimers();
    try {
      const timers = { clearTimeout: vi.fn(clearTimeout), setTimeout };
      const deadline = { ms: 500, timers };
      const late = decodeImage({ deadline, image: document.createElement("img") }, "late.png");
      const rejected = expect(late).rejects.toMatchObject({ name: "TimeoutError" });
      await vi.advanceTimersByTimeAsync(500);
      await rejected;
      const quick = decodeImage({ deadline, image: document.createElement("img") }, "quick.png");
      decodes.get("quick.png")!.finish();
      await expect(quick).resolves.toBeInstanceOf(HTMLImageElement);
      expect(timers.clearTimeout).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("revealWhenDecoded", () => {
  it("holds the layer pending until every url settles, then shows it", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    const reveal = revealWhenDecoded(cache, ["a.png", "b.png"], layer);
    decodes.get("b.png")!.fail();
    await settled(reveal.revealed);
    const held = pending(layer);
    decodes.get("a.png")!.finish();
    expect([held, await reveal.revealed, pending(layer)]).toEqual([true, true, false]);
  });

  it("shows the layer at once on cancel and resolves false", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    const reveal = revealWhenDecoded(cache, ["a.png"], layer);
    reveal.cancel();
    const shown = !pending(layer);
    layer.setAttribute(PENDING_ATTRIBUTE, "");
    decodes.get("a.png")!.finish();
    expect([shown, await reveal.revealed]).toEqual([true, false]);
    // The cancelled reveal leaves the layer alone once its art decodes.
    await cache.decoded(["a.png"]);
    expect(pending(layer)).toBe(true);
  });

  it("holds the layer pending until a promised list resolves, then until its urls settle", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    let resolve: (urls: readonly string[]) => void = () => undefined;
    const urls = new Promise<readonly string[]>((settle) => {
      resolve = settle;
    });
    const reveal = revealWhenDecoded(cache, urls, layer);
    const beforeList = [pending(layer), await settled(reveal.revealed), requested.length];
    resolve(["a.png"]);
    await settled(reveal.revealed);
    const beforeDecode = [pending(layer), [...requested]];
    decodes.get("a.png")!.finish();
    expect([beforeList, beforeDecode, await reveal.revealed, pending(layer)]).toEqual([
      [true, false, 0],
      [true, ["a.png"]],
      true,
      false,
    ]);
  });

  it("shows the layer and resolves true when the promised list rejects", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    const reveal = revealWhenDecoded(cache, Promise.reject(new Error("no list")), layer);
    expect([await reveal.revealed, pending(layer), requested]).toEqual([true, false, []]);
  });

  it("shows the layer on cancel before the promised list resolves, and leaves it after", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    let resolve: (urls: readonly string[]) => void = () => undefined;
    const urls = new Promise<readonly string[]>((settle) => {
      resolve = settle;
    });
    const reveal = revealWhenDecoded(cache, urls, layer);
    reveal.cancel();
    const shown = !pending(layer);
    layer.setAttribute(PENDING_ATTRIBUTE, "");
    resolve(["a.png"]);
    await settled(reveal.revealed);
    decodes.get("a.png")!.finish();
    await cache.decoded(["a.png"]);
    expect([shown, await reveal.revealed, pending(layer)]).toEqual([true, false, true]);
  });

  it("cancels a reveal already pending on the layer", async () => {
    const cache = createImageCache(document);
    const layer = document.createElement("div");
    const first = revealWhenDecoded(cache, ["a.png"], layer);
    const second = revealWhenDecoded(cache, ["b.png"], layer);
    decodes.get("a.png")!.finish();
    expect([await first.revealed, pending(layer)]).toEqual([false, true]);
    decodes.get("b.png")!.finish();
    expect([await second.revealed, pending(layer)]).toEqual([true, false]);
  });
});

describe("cssImageUrls", () => {
  // Computed styles keyed by element; anything unset reads as an imageless visible block.
  let styles: Map<Element, Partial<Record<string, string>>>;
  const view = {
    getComputedStyle: (element: Element) =>
      ({
        backgroundImage: "none",
        borderImageSource: "none",
        display: "block",
        visibility: "visible",
        ...styles.get(element),
      }) as unknown as CSSStyleDeclaration,
  };
  const add = (parent: Element, tag: string, style: Partial<Record<string, string>> = {}) => {
    const element = parent.ownerDocument.createElement(tag);
    parent.append(element);
    styles.set(element, style);
    return element;
  };

  // root > a (layered), hidden > b, img, dup, gone (display none) > inner, faded (visibility
  // hidden), splash (excluded) > deep, framed (border image)
  let root: HTMLElement;
  let picture: HTMLImageElement;
  let sharp: HTMLImageElement;
  beforeEach(() => {
    styles = new Map();
    root = document.createElement("div");
    styles.set(root, { backgroundImage: 'url("root.png")' });
    add(root, "span", { backgroundImage: 'url("a.png"), url(blob:https://game.test/cut)' });
    add(add(root, "div"), "i", { backgroundImage: "url('b.png')" }).parentElement!.hidden = true;
    picture = add(root, "img") as HTMLImageElement;
    picture.src = "https://game.test/art/picture.png";
    sharp = add(root, "img") as HTMLImageElement;
    sharp.src = "https://game.test/art/sharp.png";
    Object.defineProperty(sharp, "currentSrc", { value: "https://game.test/art/sharp@2x.png" });
    add(root, "p", { backgroundImage: 'url("a.png")' });
    add(add(root, "section", { backgroundImage: "url(gone.png)", display: "none" }), "b", {
      backgroundImage: "url(inner.png)",
    });
    add(root, "em", { backgroundImage: "url(faded.png)", visibility: "hidden" });
    add(add(root, "div", { backgroundImage: "url(splash.png)" }), "u", {
      backgroundImage: "url(deep.png)",
    }).parentElement!.id = "boot-splash";
    add(root, "div", { borderImageSource: 'url("frame.png")' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Archie's defaults: every element's computed background image, hidden ones included.
  it("defaults to every computed background image under root, as computed and deduplicated", () => {
    const read = vi.spyOn(window, "getComputedStyle").mockImplementation(view.getComputedStyle);
    expect(cssImageUrls({}, root)).toEqual(
      [
        "root.png",
        "a.png",
        "blob:https://game.test/cut",
        "b.png",
        "gone.png",
        "inner.png",
        "faded.png",
        "splash.png",
        "deep.png",
      ].map((url) => ({ url })),
    );
    expect(read).toHaveBeenCalledTimes(styles.size);
  });

  it("reads inline styles where the document has no window", () => {
    const detached = document.implementation.createHTMLDocument("");
    expect(detached.defaultView).toBeNull();
    const art = detached.createElement("div");
    art.style.backgroundImage = 'url("one.png")';
    const child = detached.createElement("span");
    child.style.backgroundImage = "url(two.png), url(one.png)";
    art.append(child);
    expect(cssImageUrls({}, art).map(({ url }) => url)).toEqual(["one.png", "two.png"]);
  });

  it("reads inline custom properties set before any element draws them with customProperties", () => {
    const detached = document.implementation.createHTMLDocument("");
    const layer = detached.createElement("div");
    layer.style.setProperty("--ui-button-image", 'url("blob:button")');
    layer.style.setProperty("--ui-button-slice", "3 3 3 3");
    layer.style.setProperty("--colour-ink", "#102030");
    layer.style.backgroundImage = 'url("back.png")';
    const card = detached.createElement("div");
    card.style.setProperty("--ui-card-image", 'url("blob:card")');
    layer.append(card);
    expect(cssImageUrls({}, layer).map(({ url }) => url)).toEqual(["back.png"]);
    expect(cssImageUrls({ customProperties: true }, layer).map(({ url }) => url)).toEqual([
      "back.png",
      "blob:button",
      "blob:card",
    ]);
  });

  // Ada's options: images first, both properties, absolute URLs, hidden and excluded art skipped.
  it("lists images first and skips hidden and excluded elements with Ada's options", () => {
    const options = {
      baseURI: "https://game.test/play/",
      exclude: "#boot-splash, .ada-loading, #boot-progress",
      hidden: "skip",
      images: true,
      properties: ["backgroundImage", "borderImageSource"],
      view,
    } as const;
    expect(cssImageUrls(options, root)).toEqual([
      { image: picture, url: "https://game.test/art/picture.png" },
      { image: sharp, url: "https://game.test/art/sharp@2x.png" },
      ...[
        "https://game.test/play/root.png",
        "https://game.test/play/a.png",
        "blob:https://game.test/cut",
        "https://game.test/play/inner.png",
        "https://game.test/play/frame.png",
      ].map((url) => ({ url })),
    ]);
  });

  it("reads the properties in the order given and excludes without skipping hidden art", () => {
    const urls = cssImageUrls(
      { exclude: "#boot-splash", properties: ["borderImageSource", "backgroundImage"], view },
      root,
    ).map(({ url }) => url);
    expect(urls).toEqual([
      "root.png",
      "a.png",
      "blob:https://game.test/cut",
      "b.png",
      "gone.png",
      "inner.png",
      "faded.png",
      "frame.png",
    ]);
  });
});
