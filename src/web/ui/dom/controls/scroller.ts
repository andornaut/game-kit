import { SCROLLS_ATTRIBUTE } from "../../../../ui/focusKeys.ts";
import { watchRefits } from "./actionGroup.ts";

// Keyboard reach for a scroller: an element that scrolls its content when it is taller, such as a
// modal frame's body, a lead column or a details panel. markScroller marks a scroller whose
// content is taller than it with SCROLLS_ATTRIBUTE, measured without the reserve first. A marked
// scroller reserves --ui-scroll-reserve base px at its end (ui.css), and one without a control in
// the Tab order of its own takes tabindex 0, so a keyboard can reach and scroll it; it loses both
// once it fits. A scroller holding such a control takes tabindex -1 instead, which keeps it out of
// the Tab order in every engine (Firefox gives a scroll container a tab stop of its own otherwise),
// since focusing the control scrolls it into view. A tabindex the game sets is left alone. While a
// marked scroller holds the focus, Up and Down scroll it rather than step the focus
// (ui/focusKeys scrollsFocused). A key's focus draws the focus ring's bands inside its edge on a
// ring layer over its own face and under its content (ui.css). bindScroller marks again on each
// refit, and sets the tab stop again after a change inside it that can move a control into or out
// of the Tab order. With ringRoom, the scroller keeps the focus ring's depth as room inside each
// edge (ui.css), so a ring drawn outside a row at the list's edge stays inside its clip and its
// own ring fills the room around its content instead of lying under it.

// On a scroller that keeps the focus ring's depth as room inside each edge (ScrollerOptions
// ringRoom).
export const SCROLL_RING_ROOM_ATTRIBUTE = "data-ui-scroll-ring-room";

// What can take the focus itself, so a scroller holding one in the Tab order needs no tab stop of
// its own.
const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button",
  "iframe",
  "input:not([type='hidden'])",
  "select",
  "summary",
  "textarea",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]",
].join(", ");

// The attributes that move an element in a scroller into or out of the Tab order.
const TAB_ORDER_ATTRIBUTES = [
  "contenteditable",
  "disabled",
  "hidden",
  "href",
  "inert",
  "tabindex",
  "type",
];

// The scrollers given a tabindex here, and only those it takes away again.
const tabStops = new WeakSet<HTMLElement>();

export interface ScrollerOptions {
  // Places the scroller's content again after its reserve changes, such as a stack fitted to the
  // scroller's room.
  readonly fit?: () => unknown;
  // true marks the scroller with SCROLL_RING_ROOM_ATTRIBUTE: it keeps the focus ring's depth as
  // room inside each edge, around the game's own padding (--ui-scroll-padding), and grows outward
  // by as much, so its content stays where it is placed. false removes the mark; undefined leaves
  // it as it is.
  readonly ringRoom?: boolean;
}

export interface ScrollerBindingOptions extends ScrollerOptions {
  // The events that mark the scroller again besides the window's resize, such as
  // { target: details, type: "toggle" }.
  readonly refit?: readonly { readonly target: EventTarget; readonly type: string }[];
}

export interface ScrollerBinding {
  // Marks the scroller now and returns whether it scrolls.
  fit(): boolean;
  // Removes the listeners and observers. The marks stay as last measured.
  dispose(): void;
}

// Whether scroller holds a control in the Tab order: not disabled, without a negative tabindex,
// and with no hidden or inert element between it and scroller. Native Tab, the modal layer and the
// foreground router all pass over a control at a negative tabindex, so a list of only those is
// reached through the scroller's own stop. A hidden or inert element around scroller takes it out
// with its controls, so it never decides which of them takes the stop.
function holdsFocusable(scroller: HTMLElement): boolean {
  for (const control of scroller.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    const disabled = (control as Partial<HTMLButtonElement>).disabled === true;
    const tabbed = !control.hasAttribute("tabindex") || control.tabIndex >= 0;
    const blocker = control.closest("[hidden], [inert]");
    const shown = blocker === null || blocker === scroller || !scroller.contains(blocker);
    if (!disabled && tabbed && shown) {
      return true;
    }
  }
  return false;
}

// Gives a marked scroller without a tabindex of the game's tabindex 0, or -1 while it holds a
// control in the Tab order, and takes it away once the scroller is no longer marked. Writes only
// a change.
function markTabStop(scroller: HTMLElement): void {
  const owned = tabStops.has(scroller);
  if (!owned && scroller.hasAttribute("tabindex")) {
    return;
  }
  if (scroller.hasAttribute(SCROLLS_ATTRIBUTE)) {
    const tabIndex = holdsFocusable(scroller) ? "-1" : "0";
    if (scroller.getAttribute("tabindex") !== tabIndex) {
      scroller.setAttribute("tabindex", tabIndex);
    }
    tabStops.add(scroller);
  } else if (owned) {
    scroller.removeAttribute("tabindex");
    tabStops.delete(scroller);
  }
}

// Marks scroller with SCROLLS_ATTRIBUTE while its content is taller than it, measured without the
// reserve first, then with it; options.fit places the content again after each change of the
// reserve. options.ringRoom sets or removes the ring room mark first, so the measure includes it.
// A scrolling scroller without a tabindex of the game's takes tabindex 0, or -1 while it holds a
// control in the Tab order, and loses it once it fits. Returns whether it scrolls.
export function markScroller(options: ScrollerOptions, scroller: HTMLElement): boolean {
  const { fit, ringRoom } = options;
  if (ringRoom !== undefined) {
    scroller.toggleAttribute(SCROLL_RING_ROOM_ATTRIBUTE, ringRoom);
  }
  if (scroller.hasAttribute(SCROLLS_ATTRIBUTE)) {
    scroller.removeAttribute(SCROLLS_ATTRIBUTE);
    fit?.();
  }
  const scrolls = scroller.scrollHeight > scroller.clientHeight + 1;
  if (scrolls) {
    scroller.setAttribute(SCROLLS_ATTRIBUTE, "");
    fit?.();
  }
  markTabStop(scroller);
  return scrolls;
}

// Removes markScroller's marks from scroller, for one that no longer scrolls natively: the
// attribute and a tabindex markScroller gave it. The ring room mark stays.
export function clearScroller(scroller: HTMLElement): void {
  scroller.removeAttribute(SCROLLS_ATTRIBUTE);
  if (tabStops.delete(scroller)) {
    scroller.removeAttribute("tabindex");
  }
}

// Marks scroller now (markScroller) and again on the window's resize, on each refit event, each
// time the document's fonts finish loading and after nodes or text in it change or an element in
// it or above it is shown or hidden (watchRefits), until dispose. Its tab stop is set again
// (markTabStop) after an element in it changes one of TAB_ORDER_ATTRIBUTES, such as a row enabled,
// shown, made inert or given a tabindex after the first mark. Mark it again through fit after a
// style or class change.
export function bindScroller(
  options: ScrollerBindingOptions,
  scroller: HTMLElement,
): ScrollerBinding {
  const { refit = [], ...markOptions } = options;
  const fit = () => markScroller(markOptions, scroller);
  const onRefit = () => {
    fit();
  };
  const events = [
    ...(scroller.ownerDocument.defaultView === null
      ? []
      : [{ target: scroller.ownerDocument.defaultView, type: "resize" }]),
    ...refit,
  ];
  for (const { target, type } of events) {
    target.addEventListener(type, onRefit);
  }
  const stopRefits = watchRefits(fit, scroller);
  // The scroller's own attributes are its tab stop's and the game's, so only those of the
  // elements in it set the stop again.
  const Observer = scroller.ownerDocument.defaultView?.MutationObserver;
  const tabOrder =
    Observer === undefined
      ? undefined
      : new Observer((records) => {
          if (records.some(({ target }) => target !== scroller)) {
            markTabStop(scroller);
          }
        });
  tabOrder?.observe(scroller, {
    attributeFilter: TAB_ORDER_ATTRIBUTES,
    attributes: true,
    subtree: true,
  });
  let disposed = false;
  fit();
  return {
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const { target, type } of events) {
        target.removeEventListener(type, onRefit);
      }
      stopRefits();
      tabOrder?.disconnect();
    },
    fit,
  };
}
