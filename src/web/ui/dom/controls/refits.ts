// Refits of watched subtrees: each document's watched subtrees and their fits, under one observer
// of the document. actionGroup.ts re-exports the public names.

interface Refit {
  readonly fit: () => unknown;
  readonly subtree: HTMLElement;
  readonly triggers: RefitTriggers;
}

// What refits a watched subtree: "all", font loads and changes in or over it, or "fonts", font
// loads alone, for a subtree whose own renders rewrite it.
export type RefitTriggers = "all" | "fonts";

export interface RefitOptions {
  // Default "all".
  readonly triggers?: RefitTriggers;
}

interface DocumentRefits {
  readonly entries: Set<Refit>;
  readonly observer: MutationObserver | undefined;
}

const documentRefits = new WeakMap<Document, DocumentRefits>();
// A loadingdone event runs every refit once, whichever subtree's listener takes it first.
const fontEvents = new WeakSet<Event>();

// Runs the due refits in one batch: outer subtrees before the subtrees inside them, in document
// order, then each outer one again, innermost first, after those inside it, so it measures what
// they arranged. A subtree not in its document is skipped. The changes the fits make are then
// dropped, so a refit never triggers another, and the first error a fit throws is rethrown after
// the others have run.
function runRefits(refits: DocumentRefits, due: ReadonlySet<Refit>): void {
  const order = [...due]
    .filter(({ subtree }) => subtree.isConnected)
    .sort((left, right) =>
      left.subtree === right.subtree
        ? 0
        : left.subtree.compareDocumentPosition(right.subtree) &
            left.subtree.DOCUMENT_POSITION_FOLLOWING
          ? -1
          : 1,
    );
  const outer = order
    .filter(({ subtree }) =>
      order.some((other) => other.subtree !== subtree && subtree.contains(other.subtree)),
    )
    .reverse();
  let failure: { readonly error: unknown } | undefined;
  for (const refit of [...order, ...outer]) {
    if (!refits.entries.has(refit)) {
      continue;
    }
    try {
      refit.fit();
    } catch (error) {
      failure ??= { error };
    }
  }
  refits.observer?.takeRecords();
  if (failure !== undefined) {
    throw failure.error;
  }
}

// The refits a batch of changes makes due: each subtree holding a changed node, and each subtree
// inside a node that was shown, hidden or added.
function dueRefits(refits: DocumentRefits, records: readonly MutationRecord[]): Set<Refit> {
  const due = new Set<Refit>();
  for (const { addedNodes, target, type } of records) {
    const changed = type === "attributes" ? [target] : [...addedNodes];
    for (const refit of refits.entries) {
      if (
        refit.triggers === "all" &&
        !due.has(refit) &&
        (refit.subtree.contains(target) || changed.some((node) => node.contains(refit.subtree)))
      ) {
        due.add(refit);
      }
    }
  }
  return due;
}

function refitsOf(document: Document): DocumentRefits {
  let refits = documentRefits.get(document);
  if (refits === undefined) {
    const Observer = document.defaultView?.MutationObserver;
    const entries = new Set<Refit>();
    const observer =
      Observer === undefined
        ? undefined
        : new Observer((records) => {
            const due = dueRefits(created, records);
            if (due.size > 0) {
              runRefits(created, due);
            }
          });
    const created: DocumentRefits = { entries, observer };
    observer?.observe(document, {
      attributeFilter: ["hidden"],
      attributes: true,
      characterData: true,
      childList: true,
      subtree: true,
    });
    documentRefits.set(document, created);
    refits = created;
  }
  return refits;
}

// Calls fit each time the document's fonts finish loading and after a change that can move
// subtree's layout: an element in it, or subtree or an ancestor, shown or hidden (the hidden
// attribute), a node added to or removed from it, its text changed, or subtree added to the
// document. Each batch of changes, delivered together, fits each watched subtree it touches once,
// outer subtrees first and again after those inside them; the changes the fits make are dropped.
// options.triggers "fonts" fits on font loads alone, and refitWithin still fits it. A subtree not
// in its document is not fitted. Until the returned removal.
export function watchRefits(fit: () => unknown, subtree: HTMLElement): () => void;
export function watchRefits(
  options: RefitOptions,
  fit: () => unknown,
  subtree: HTMLElement,
): () => void;
export function watchRefits(
  ...args:
    readonly [() => unknown, HTMLElement] | readonly [RefitOptions, () => unknown, HTMLElement]
): () => void {
  const [options, fit, subtree] = args.length === 2 ? [{}, ...args] : args;
  const document = subtree.ownerDocument;
  const refits = refitsOf(document);
  const refit: Refit = { fit, subtree, triggers: options.triggers ?? "all" };
  refits.entries.add(refit);
  const { fonts } = document as Partial<Pick<Document, "fonts">>;
  const onFonts = (event: Event) => {
    if (fontEvents.has(event)) {
      return;
    }
    fontEvents.add(event);
    // Every refit runs, so the changes not yet delivered need no batch of their own.
    refits.observer?.takeRecords();
    runRefits(refits, new Set(refits.entries));
  };
  fonts?.addEventListener("loadingdone", onFonts);
  let removed = false;
  return () => {
    if (removed) {
      return;
    }
    removed = true;
    fonts?.removeEventListener("loadingdone", onFonts);
    refits.entries.delete(refit);
    if (refits.entries.size === 0) {
      refits.observer?.disconnect();
      documentRefits.delete(document);
    }
  };
}

// Fits every subtree watched (watchRefits) in root, root's own included and whatever its triggers,
// now and in the same order as a batch of changes, such as after the game's view scale changes.
// Changes not yet delivered join the batch, and the changes the fits make are dropped.
export function refitWithin(root: Element): void {
  const refits = documentRefits.get(root.ownerDocument);
  if (refits === undefined) {
    return;
  }
  const due = dueRefits(refits, refits.observer?.takeRecords() ?? []);
  for (const refit of refits.entries) {
    if (root.contains(refit.subtree)) {
      due.add(refit);
    }
  }
  runRefits(refits, due);
}
