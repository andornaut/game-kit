// Required web fonts as RequiredLoadingResource providers for createRequiredLoading. Two modes:
// requiredFontFace constructs and registers a FontFace from a caller source, and
// requiredStylesheetFont validates a face that a document stylesheet's @font-face rule declares.
// Neither has a change signal of its own in RequiredLoadingResource, so each adds onStatus, whose
// listener the caller points at the registry's invalidate.
import { createLoadingAttempts, requiredAttempt, type RequiredLoadingResource } from "../index.ts";

interface RequiredFont extends RequiredLoadingResource {
  // Calls listener after status() may have changed. The returned function unsubscribes it, after
  // which it is never called again.
  onStatus(listener: () => void): () => void;
  retry(): Promise<void>;
}

interface FontFaceSource {
  readonly descriptors: FontFaceDescriptors;
  readonly family: string;
  // A CSS src value, such as url("/fonts/body.woff2") format("woff2").
  readonly source: string;
}

type FontTimer = Pick<Window, "clearTimeout" | "setTimeout">;

interface FontFaceContext {
  readonly document: Pick<Document, "fonts">;
  // eager starts an unloaded face loading at once; lazy leaves it for its first use or retry().
  readonly loading: "eager" | "lazy";
  // Milliseconds a load that an eager start or retry() begins may take before the face counts as
  // failed, on timer. Give both or neither; without them a load may stay loading indefinitely.
  readonly timeout?: number;
  readonly timer?: FontTimer;
}

interface FontTimeout {
  readonly timeout: number;
  readonly timer: FontTimer;
}

interface Registered {
  readonly resource: RequiredFont;
  readonly start: () => void;
  // The timeout of the loads started from now on.
  readonly limit: (timing: FontTimeout) => void;
}

const registered = new WeakMap<object, Map<string, Registered>>();

const ignore = () => undefined;

function faceKey(face: FontFaceSource): string {
  const descriptors = Object.entries(face.descriptors).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([face.family, face.source, descriptors]);
}

function notifyAll(listeners: ReadonlySet<() => void>): void {
  const errors: unknown[] = [];
  for (const listener of [...listeners]) {
    if (listeners.has(listener)) {
      try {
        listener();
      } catch (error) {
        errors.push(error);
      }
    }
  }
  if (errors.length > 0) {
    throw errors.length === 1 ? errors[0] : new AggregateError(errors, "Font listener failed");
  }
}

function registerFontFace(fonts: FontFaceSet, face: FontFaceSource): Registered {
  const listeners = new Set<() => void>();
  const create = () => {
    const next = new FontFace(face.family, face.source, face.descriptors);
    // The face settles however its load starts: retry(), an eager start or the page's first use.
    const settle = () => {
      if (next === current) {
        notifyAll(listeners);
      }
    };
    void next.loaded.then(settle, settle);
    return next;
  };
  let current: FontFace = create();
  let loading: Promise<void> | undefined;
  let timing: FontTimeout | undefined;
  // The face whose load outlasted its timeout. It counts as failed unless it loads after all.
  let timedOut: FontFace | undefined;
  fonts.add(current);
  const load = () => {
    const face = current;
    const limit = timing;
    let deadline: number | undefined;
    const loaded = face.load().then(ignore);
    const attempt =
      limit === undefined
        ? loaded
        : Promise.race([
            loaded,
            new Promise<never>((_, reject) => {
              deadline = limit.timer.setTimeout(() => {
                reject(new Error(`Required ${face.family} font timed out`));
                if (face === current && face.status !== "loaded" && face.status !== "error") {
                  timedOut = face;
                  notifyAll(listeners);
                }
              }, limit.timeout);
            }),
          ]);
    const flight = attempt.finally(() => {
      limit?.timer.clearTimeout(deadline);
      if (loading === flight) {
        loading = undefined;
      }
    });
    loading = flight;
    return flight;
  };
  const resource: RequiredFont = {
    onStatus(listener) {
      const subscription = () => listener();
      listeners.add(subscription);
      return () => {
        listeners.delete(subscription);
      };
    },
    retry() {
      if (current.status === "loaded") {
        return Promise.resolve();
      }
      if (loading !== undefined && timedOut !== current) {
        return loading;
      }
      if (current.status === "error" || timedOut === current) {
        fonts.delete(current);
        current = create();
        fonts.add(current);
      }
      return load();
    },
    status: () =>
      current.status === "loaded"
        ? "ready"
        : current.status === "error" || timedOut === current
          ? "failed"
          : "loading",
  };
  return {
    limit(next) {
      timing = next;
    },
    resource,
    start() {
      if (current.status === "unloaded" && loading === undefined) {
        void load().catch(ignore);
      }
    },
  };
}

// The resource for one constructed face, registered at most once per document: a repeat call
// with the same family, source and descriptors returns the same resource. The face joins
// document.fonts before any load, so CSS that names the family uses it. Status is ready once the
// face has loaded, failed once it errored and loading otherwise, unloaded included. retry()
// resolves at once for a loaded face and shares a load in flight. An errored face is deleted
// from document.fonts and replaced by a new one, added before it loads. A failed load rejects
// retry() with its error. With timeout and timer, a load that an eager start or retry() begins
// and that has not settled after timeout ms marks the face failed, rejects that retry() and lets
// the next retry() replace the face as it does an errored one; a face that loads after all is
// ready. The timeout of the latest call that gives one applies to the loads started after it,
// and the page's own first-use load of a lazy face has none. Without them there is no timeout.
// Throws RangeError for a timeout without a timer or a timer without a timeout. Returns
// undefined, registering nothing, when the document has no fonts set or FontFace is undefined;
// the caller decides whether that fails.
export function requiredFontFace(
  context: FontFaceContext,
  face: FontFaceSource,
): RequiredFont | undefined {
  const { document, timeout, timer } = context;
  if ((timeout === undefined) !== (timer === undefined)) {
    throw new RangeError("requiredFontFace takes timeout and timer together");
  }
  if (document.fonts == null || typeof FontFace === "undefined") {
    return undefined;
  }
  let faces = registered.get(document);
  if (faces === undefined) {
    faces = new Map();
    registered.set(document, faces);
  }
  const key = faceKey(face);
  let entry = faces.get(key);
  if (entry === undefined) {
    entry = registerFontFace(document.fonts, face);
    faces.set(key, entry);
  }
  if (timeout !== undefined && timer !== undefined) {
    entry.limit({ timeout, timer });
  }
  if (context.loading === "eager") {
    entry.start();
  }
  return entry.resource;
}

interface StylesheetFontContext {
  readonly document: Pick<Document, "fonts" | "styleSheets">;
  // The CSS font-size of the font specification checked through document.fonts, such as 16px.
  readonly size: string;
  // Milliseconds an attempt may take before it fails.
  readonly timeout: number;
  readonly timer: FontTimer;
}

interface StylesheetFontFace {
  readonly family: string;
  // The @font-face rule's font-weight value, such as 400.
  readonly weight: string;
}

interface RequiredStylesheetFont extends RequiredFont {
  // Cancels the attempt in flight and its timeout, and unsubscribes every listener.
  dispose(): void;
  // Starts the first attempt. Status is loading until then.
  start(): Promise<void>;
}

const familyName = (family: string) => family.replaceAll(/["']/gu, "").trim();

// The sheet's rules, or none for a sheet whose rules cannot be read, such as a cross-origin one,
// whose cssRules getter throws SecurityError.
const readableRules = (sheet: CSSStyleSheet): readonly CSSRule[] => {
  try {
    return [...sheet.cssRules];
  } catch {
    return [];
  }
};

const cssFamily = (family: string) =>
  /^[A-Za-z_][\w-]*$/u.test(family) ? family : JSON.stringify(family);

// The resource for one weight of a family that the document's stylesheets declare, so the page
// keeps a single font source. Each attempt looks the face up in document.fonts by family and
// weight. An errored face's @font-face rule (the last matching rule) is reinserted at its index,
// which can replace the sheet's other faces of the family, so from then on every attempt also
// validates every weight that sheet declares for the family. A weight is ready when its current
// face has loaded, document.fonts.load of its specification includes that face and
// document.fonts.check passes. An attempt fails on a missing rule or face, a failed load, an
// unusable face or the timeout, which is cleared when the attempt ends or is cancelled. A
// stylesheet whose rules cannot be read, such as a cross-origin one, is skipped, so a rule it
// holds counts as missing. A stale attempt returns without judging. retry() starts another
// attempt only from failed.
export function requiredStylesheetFont(
  context: StylesheetFontContext,
  face: StylesheetFontFace,
): RequiredStylesheetFont {
  const { document, timer } = context;
  const { family } = face;
  const listeners = new Set<() => void>();
  const validationWeights = new Set([face.weight]);
  const isFamily = (rule: CSSRule): rule is CSSFontFaceRule =>
    rule instanceof CSSFontFaceRule &&
    familyName(rule.style.getPropertyValue("font-family")) === family;
  const sourceRule = (wanted: string) => {
    let source: CSSFontFaceRule | undefined;
    for (const sheet of document.styleSheets) {
      for (const rule of readableRules(sheet)) {
        if (isFamily(rule) && rule.style.getPropertyValue("font-weight") === wanted) {
          source = rule;
        }
      }
    }
    return source;
  };
  const currentFace = (wanted: string) =>
    [...document.fonts].find(
      (candidate) => familyName(candidate.family) === family && candidate.weight === wanted,
    );
  const attempts = createLoadingAttempts({
    async load(attempt) {
      for (const wanted of [...validationWeights]) {
        const sheet = sourceRule(wanted)?.parentStyleSheet;
        if (currentFace(wanted)?.status === "error" && sheet != null) {
          for (const rule of sheet.cssRules) {
            if (isFamily(rule)) {
              validationWeights.add(rule.style.getPropertyValue("font-weight"));
            }
          }
        }
      }
      for (const wanted of validationWeights) {
        const source = sourceRule(wanted);
        const current = currentFace(wanted);
        if (source === undefined || current === undefined) {
          throw new Error(`Missing required ${family} ${wanted} source`);
        }
        if (current.status === "error") {
          const sheet = source.parentStyleSheet!;
          const index = [...sheet.cssRules].indexOf(source);
          sheet.insertRule(source.cssText, index);
          sheet.deleteRule(index + 1);
        }
      }
      let deadline: number | undefined;
      attempt.onCancel(() => timer.clearTimeout(deadline));
      const timedOut = new Promise<never>((_, reject) => {
        deadline = timer.setTimeout(() => {
          reject(new Error(`Required ${family} ${face.weight} timed out`));
        }, context.timeout);
      });
      const validate = async (wanted: string) => {
        await currentFace(wanted)!.load();
        if (!attempt.isCurrent()) {
          return;
        }
        const font = `${wanted} ${context.size} ${cssFamily(family)}`;
        const loaded = await document.fonts.load(font);
        if (!attempt.isCurrent()) {
          return;
        }
        const current = currentFace(wanted);
        if (
          current === undefined ||
          current.status !== "loaded" ||
          !loaded.includes(current) ||
          !document.fonts.check(font)
        ) {
          throw new Error(`Required ${family} ${wanted} is not usable`);
        }
      };
      try {
        await Promise.race([Promise.all([...validationWeights].map(validate)), timedOut]);
      } finally {
        timer.clearTimeout(deadline);
      }
    },
    onState() {
      notifyAll(listeners);
    },
  });
  return {
    dispose() {
      listeners.clear();
      attempts.dispose();
    },
    onStatus(listener) {
      const subscription = () => listener();
      listeners.add(subscription);
      return () => {
        listeners.delete(subscription);
      };
    },
    retry: () => attempts.retry(),
    start: () => attempts.start(),
    status: requiredAttempt({}, attempts).status,
  };
}
