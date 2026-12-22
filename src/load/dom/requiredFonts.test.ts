import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRequiredLoading } from "../loadingAttempts.ts";
import { requiredFontFace, requiredStylesheetFont } from "./requiredFonts.ts";

async function flush() {
  for (let turn = 0; turn < 20; turn++) {
    // Face loads, attempt state and registry callbacks settle in separate promise turns.
    // eslint-disable-next-line no-await-in-loop
    await Promise.resolve();
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requiredFontFace", () => {
  // Each constructed face records its arguments; the test settles its load.
  let events: string[];
  let faces: Face[];
  class Face {
    readonly descriptors: FontFaceDescriptors;
    readonly family: string;
    readonly loaded: Promise<Face>;
    readonly source: string;
    status: FontFaceLoadStatus = "unloaded";
    finish!: () => void;
    fail!: (error: Error) => void;
    constructor(family: string, source: string, descriptors: FontFaceDescriptors) {
      this.family = family;
      this.source = source;
      this.descriptors = descriptors;
      this.loaded = new Promise<Face>((resolve, reject) => {
        this.finish = () => {
          this.status = "loaded";
          resolve(this);
        };
        this.fail = (error) => {
          this.status = "error";
          reject(error);
        };
      });
      faces.push(this);
      events.push(`create ${faces.length}`);
    }
    load() {
      events.push(`load ${faces.indexOf(this) + 1}`);
      if (this.status === "unloaded") {
        this.status = "loading";
      }
      return this.loaded;
    }
  }
  const page = () => {
    const set = new Set<Face>();
    const fonts = {
      add: vi.fn((face: Face) => {
        events.push(`add ${faces.indexOf(face) + 1}`);
        set.add(face);
      }),
      delete: vi.fn((face: Face) => {
        events.push(`delete ${faces.indexOf(face) + 1}`);
        return set.delete(face);
      }),
    };
    return { document: { fonts } as unknown as Document, set };
  };
  const BODY = {
    descriptors: { display: "block", style: "normal", weight: "400" },
    family: "Chibi Sans",
    source: 'url("/fonts/body.woff2") format("woff2")',
  } as const;

  beforeEach(() => {
    events = [];
    faces = [];
    vi.stubGlobal("FontFace", Face);
  });

  it("registers each face once per document and adds it without loading", () => {
    const { document, set } = page();
    const body = requiredFontFace({ document, loading: "lazy" }, BODY);
    const again = requiredFontFace(
      { document, loading: "lazy" },
      { ...BODY, descriptors: { weight: "400", display: "block", style: "normal" } },
    );
    const bold = requiredFontFace(
      { document, loading: "lazy" },
      { ...BODY, descriptors: { ...BODY.descriptors, weight: "700" } },
    );
    const other = requiredFontFace({ document: page().document, loading: "lazy" }, BODY);
    expect(again).toBe(body);
    expect(bold).not.toBe(body);
    expect(other).not.toBe(body);
    expect(events).toEqual(["create 1", "add 1", "create 2", "add 2", "create 3", "add 3"]);
    expect([...set]).toEqual([faces[0], faces[1]]);
    expect(faces[0]).toMatchObject(BODY);
    expect(body!.status()).toBe("loading");
  });

  it("starts an eager face loading after adding it, once", () => {
    const { document } = page();
    requiredFontFace({ document, loading: "eager" }, BODY);
    requiredFontFace({ document, loading: "eager" }, BODY);
    expect(events).toEqual(["create 1", "add 1", "load 1"]);
  });

  it("reports loaded as ready and error as failed", async () => {
    const { document } = page();
    const body = requiredFontFace({ document, loading: "eager" }, BODY)!;
    faces[0]!.fail(new Error("font IO failed"));
    await flush();
    expect(body.status()).toBe("failed");
    const retry = body.retry();
    expect(body.status()).toBe("loading");
    faces[1]!.finish();
    await retry;
    expect(body.status()).toBe("ready");
  });

  it("resolves retry at once when loaded and shares a load in flight", async () => {
    const { document } = page();
    const body = requiredFontFace({ document, loading: "lazy" }, BODY)!;
    const first = body.retry();
    expect(body.retry()).toBe(first);
    faces[0]!.finish();
    await first;
    events.length = 0;
    await body.retry();
    expect(events).toEqual([]);
  });

  it("replaces an errored face before loading and rejects with the load's error", async () => {
    const { document, set } = page();
    const body = requiredFontFace({ document, loading: "lazy" }, BODY)!;
    const error = new Error("font IO failed");
    const first = body.retry();
    faces[0]!.fail(error);
    await expect(first).rejects.toBe(error);
    events.length = 0;
    const second = body.retry();
    expect(events).toEqual(["delete 1", "create 2", "add 2", "load 2"]);
    expect([...set]).toEqual([faces[1]]);
    const again = new Error("still failing");
    faces[1]!.fail(again);
    await expect(second).rejects.toBe(again);
  });

  // A timer whose handlers run only when the test fires them.
  const manualTimer = () => {
    const handlers = new Map<number, () => void>();
    let next = 0;
    const timer = {
      clearTimeout: vi.fn((id?: number) => {
        handlers.delete(id!);
      }),
      setTimeout: vi.fn((handler: () => void) => {
        next += 1;
        handlers.set(next, handler);
        return next;
      }),
    } as unknown as Pick<Window, "clearTimeout" | "setTimeout">;
    return { handlers, timer };
  };

  it("fails a face whose load outlasts the timeout and replaces it on retry", async () => {
    const { document, set } = page();
    const { handlers, timer } = manualTimer();
    const body = requiredFontFace({ document, loading: "eager", timeout: 8000, timer }, BODY)!;
    const listener = vi.fn();
    body.onStatus(listener);
    expect(timer.setTimeout).toHaveBeenCalledExactlyOnceWith(expect.any(Function), 8000);
    expect(body.status()).toBe("loading");
    handlers.get(1)!();
    expect(body.status()).toBe("failed");
    expect(listener).toHaveBeenCalledOnce();
    await flush();
    events.length = 0;
    const retry = body.retry();
    expect(events).toEqual(["delete 1", "create 2", "add 2", "load 2"]);
    expect([...set]).toEqual([faces[1]]);
    expect(body.status()).toBe("loading");
    handlers.get(2)!();
    await expect(retry).rejects.toThrow("Required Chibi Sans font timed out");
    expect(body.status()).toBe("failed");
    const last = body.retry();
    faces[2]!.finish();
    await last;
    expect(body.status()).toBe("ready");
    expect(handlers.size).toBe(0);
  });

  it("clears the timeout when the load settles and counts a late load as ready", async () => {
    const { document } = page();
    const { handlers, timer } = manualTimer();
    const body = requiredFontFace({ document, loading: "lazy", timeout: 8000, timer }, BODY)!;
    expect(timer.setTimeout).not.toHaveBeenCalled();
    const first = body.retry();
    faces[0]!.fail(new Error("font IO failed"));
    await expect(first).rejects.toThrow("font IO failed");
    expect(handlers.size).toBe(0);
    void body.retry().catch(() => undefined);
    handlers.get(2)!();
    expect(body.status()).toBe("failed");
    faces[1]!.finish();
    await flush();
    expect(body.status()).toBe("ready");
    events.length = 0;
    await body.retry();
    expect(events).toEqual([]);
  });

  it("refuses a timeout without a timer and a timer without a timeout", () => {
    const { document } = page();
    const { timer } = manualTimer();
    expect(() => requiredFontFace({ document, loading: "lazy", timeout: 8000 }, BODY)).toThrow(
      new RangeError("requiredFontFace takes timeout and timer together"),
    );
    expect(() => requiredFontFace({ document, loading: "lazy", timer }, BODY)).toThrow(RangeError);
    expect(events).toEqual([]);
  });

  it("sets no timeout on a load without one", async () => {
    vi.useFakeTimers();
    try {
      const { document } = page();
      const body = requiredFontFace({ document, loading: "lazy" }, BODY)!;
      void body.retry();
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(body.status()).toBe("loading");
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("registers nothing without a fonts set or FontFace", () => {
    const { document } = page();
    expect(requiredFontFace({ document: {} as Document, loading: "eager" }, BODY)).toBeUndefined();
    vi.stubGlobal("FontFace", undefined);
    expect(requiredFontFace({ document, loading: "eager" }, BODY)).toBeUndefined();
    vi.stubGlobal("FontFace", Face);
    expect(requiredFontFace({ document, loading: "lazy" }, BODY)).toBeDefined();
    expect(events).toEqual(["create 1", "add 1"]);
  });

  it("notifies on each current face's settle, however it started, until unsubscribed", async () => {
    const { document } = page();
    const body = requiredFontFace({ document, loading: "lazy" }, BODY)!;
    const listener = vi.fn();
    const stop = body.onStatus(listener);
    // The page's first use of the family loads the face.
    void faces[0]!.load().catch(() => undefined);
    faces[0]!.fail(new Error("font IO failed"));
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
    const retry = body.retry();
    faces[1]!.finish();
    await retry;
    await flush();
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
    const bold = requiredFontFace(
      { document, loading: "lazy" },
      { ...BODY, descriptors: { ...BODY.descriptors, weight: "700" } },
    )!;
    bold.onStatus(listener)();
    void bold.retry().catch(() => undefined);
    faces[2]!.fail(new Error("font IO failed"));
    await flush();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("drives required loading through failure and an explicit retry", async () => {
    const { document } = page();
    const body = requiredFontFace({ document, loading: "eager" }, BODY)!;
    const required = createRequiredLoading([body]);
    const stop = body.onStatus(required.invalidate);
    const ready = vi.fn();
    required.wait(ready);
    faces[0]!.fail(new Error("font IO failed"));
    await flush();
    expect(required.state.kind).toBe("failed");
    const retry = required.retry();
    expect(required.state.kind).toBe("loading");
    faces[1]!.finish();
    await retry;
    expect(required.state.kind).toBe("ready");
    expect(ready).toHaveBeenCalledOnce();
    stop();
    required.dispose();
  });
});

describe("requiredStylesheetFont", () => {
  // One stylesheet of @font-face rules whose edits rebuild every connected face, as a browser
  // may. fonts.load loads the face its specification names.
  function fixture(family = "AdaUI") {
    const active = new Set<Face>();
    const pending: { face: Face; reject: () => void; resolve: () => void }[] = [];
    class Face {
      readonly family = family;
      status: FontFaceLoadStatus = "unloaded";
      readonly weight: string;
      constructor(weight: string) {
        this.weight = weight;
      }
      load() {
        if (this.status === "loaded") {
          return Promise.resolve(this);
        }
        return new Promise<Face>((resolve, reject) => {
          this.status = "loading";
          pending.push({
            face: this,
            reject: () => {
              this.status = "error";
              reject(new Error("font IO failed"));
            },
            resolve: () => {
              this.status = "loaded";
              resolve(this);
            },
          });
        });
      }
    }
    class Rule {
      face: Face;
      readonly weight: string;
      constructor(weight: string) {
        this.weight = weight;
        this.face = new Face(weight);
        active.add(this.face);
      }
      get cssText() {
        return this.weight;
      }
      get parentStyleSheet() {
        return sheet;
      }
      style = {
        getPropertyValue: (property: string) =>
          ({ "font-family": `"${family}"`, "font-weight": this.weight })[property] ?? "",
      };
    }
    const rebuildFaces = () => {
      active.clear();
      for (const rule of sheet.cssRules) {
        rule.face = new Face(rule.weight);
        active.add(rule.face);
      }
    };
    const sheet = {
      cssRules: [] as Rule[],
      deleteRule: vi.fn((index: number) => {
        sheet.cssRules.splice(index, 1);
        rebuildFaces();
      }),
      insertRule: vi.fn((text: string, index: number) => {
        sheet.cssRules.splice(index, 0, new Rule(text));
        rebuildFaces();
      }),
    };
    sheet.cssRules.push(new Rule("400"), new Rule("700"));
    vi.stubGlobal("CSSFontFaceRule", Rule);
    const fonts = {
      [Symbol.iterator]: () => active.values(),
      check: vi.fn((): boolean => true),
      load: vi.fn(async (font: string) => {
        const current = [...active].find((face) => font.startsWith(face.weight));
        if (current && current.status !== "loaded") {
          await current.load();
        }
        return current ? [current] : [];
      }),
    };
    let nextTimer = 0;
    const timeouts = new Map<number, () => void>();
    const timer = {
      clearTimeout: vi.fn((id?: number) => {
        timeouts.delete(id!);
      }),
      setTimeout: vi.fn((handler: () => void) => {
        nextTimer += 1;
        timeouts.set(nextTimer, handler);
        return nextTimer;
      }),
    } as unknown as Pick<Window, "clearTimeout" | "setTimeout">;
    const document = { fonts, styleSheets: [sheet] } as unknown as Document;
    const required = createRequiredLoading();
    const font = (weight: string) => {
      const resource = requiredStylesheetFont(
        { document, size: "16px", timeout: 30_000, timer },
        { family, weight },
      );
      resource.onStatus(required.invalidate);
      required.observe(resource);
      return resource;
    };
    return { active, document, fonts, font, pending, required, sheet, timeouts, timer };
  }

  it("revalidates every weight of the sheet after reinserting an errored rule", async () => {
    const f = fixture();
    const regularFont = f.font("400");
    const boldFont = f.font("700");
    const enter = vi.fn(() => [...f.active].map(({ status, weight }) => ({ status, weight })));
    f.required.wait(enter);
    expect(regularFont.status()).toBe("loading");
    void regularFont.start();
    void boldFont.start();
    await flush();
    const regular = f.pending[0]!.face;
    f.pending[0]!.resolve();
    f.pending[1]!.reject();
    await flush();
    expect([regularFont.status(), boldFont.status()]).toEqual(["ready", "failed"]);
    expect(f.required.state.kind).toBe("failed");
    const retry = f.required.retry();
    await flush();
    expect(f.pending.map(({ face }) => face.weight)).toEqual(["400", "700", "700", "400"]);
    expect(f.sheet.insertRule).toHaveBeenCalledWith("700", 1);
    expect(f.sheet.deleteRule).toHaveBeenCalledWith(2);
    expect(f.active.has(regular)).toBe(false);
    expect(f.required.state.kind).toBe("loading");
    f.pending[2]!.resolve();
    await flush();
    expect(enter).not.toHaveBeenCalled();
    f.pending[3]!.resolve();
    await retry;
    expect(f.required.state.kind).toBe("ready");
    expect(enter.mock.results[0]!.value).toEqual([
      { status: "loaded", weight: "400" },
      { status: "loaded", weight: "700" },
    ]);
    expect(f.sheet.cssRules.map(({ weight }) => weight)).toEqual(["400", "700"]);
    expect(f.fonts.check).toHaveBeenCalledWith("400 16px AdaUI");
    expect(f.fonts.check).toHaveBeenCalledWith("700 16px AdaUI");
    expect(f.timeouts.size).toBe(0);
  });

  it("fails a loaded face that the check rejects or the load does not include", async () => {
    const f = fixture();
    f.fonts.check.mockReturnValue(false);
    const regular = f.font("400");
    void regular.start();
    await flush();
    f.pending[0]!.resolve();
    await flush();
    expect(regular.status()).toBe("failed");
    f.fonts.check.mockReturnValue(true);
    f.fonts.load.mockResolvedValueOnce([]);
    void regular.retry();
    await flush();
    expect(regular.status()).toBe("failed");
    void regular.retry();
    await flush();
    expect(regular.status()).toBe("ready");
  });

  it("quotes a family that is not a single identifier in its specification", async () => {
    const f = fixture("Ada UI");
    const regular = f.font("400");
    void regular.start();
    await flush();
    f.pending[0]!.resolve();
    await flush();
    expect(f.fonts.check).toHaveBeenCalledWith('400 16px "Ada UI"');
    expect(regular.status()).toBe("ready");
  });

  it("skips a stylesheet whose rules cannot be read", async () => {
    const f = fixture();
    const unreadable = {
      get cssRules(): never {
        throw new DOMException("Cannot access rules", "SecurityError");
      },
    };
    (f.document.styleSheets as unknown as unknown[]).unshift(unreadable);
    (f.document.styleSheets as unknown as unknown[]).push(unreadable);
    const regular = f.font("400");
    const started = regular.start();
    await flush();
    f.pending[0]!.resolve();
    await started;
    expect(regular.status()).toBe("ready");
  });

  it("fails a missing source rule", async () => {
    const f = fixture();
    const black = f.font("900");
    await black.start();
    expect(black.status()).toBe("failed");
    expect(f.required.state.kind).toBe("failed");
    expect(f.fonts.load).not.toHaveBeenCalled();
  });

  it("fails an attempt at its timeout and clears the timeout on cancel", async () => {
    const f = fixture();
    const regular = f.font("400");
    void regular.start();
    await flush();
    expect(f.timer.setTimeout).toHaveBeenCalledWith(expect.any(Function), 30_000);
    const [id, expire] = [...f.timeouts][0]!;
    expire();
    await flush();
    expect(regular.status()).toBe("failed");
    expect(f.required.state.kind).toBe("failed");
    expect(f.timer.clearTimeout).toHaveBeenCalledWith(id);
    void regular.retry();
    await flush();
    expect(f.timeouts.size).toBe(1);
    regular.dispose();
    expect(f.timeouts.size).toBe(0);
  });

  it("returns a stale attempt silently after dispose", async () => {
    const f = fixture();
    const regular = f.font("400");
    const listener = vi.fn();
    regular.onStatus(listener);
    void regular.start();
    await flush();
    const calls = listener.mock.calls.length;
    regular.dispose();
    f.pending[0]!.resolve();
    await flush();
    expect(f.fonts.load).not.toHaveBeenCalled();
    expect(f.fonts.check).not.toHaveBeenCalled();
    expect(listener).toHaveBeenCalledTimes(calls);
    expect(regular.status()).toBe("loading");
  });
});
