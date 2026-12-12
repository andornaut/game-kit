import type { ModalInputGate, ModalInputScope } from "../../../../input/index.ts";
import {
  type ActionArrangement,
  arrangeActionGrid,
  arrangeActions,
} from "../../../../ui/actions/actionGroup.ts";
import {
  MODAL_FRAME,
  type ModalFrameContext,
  type ModalFrameLayout,
  type ModalFrameRooms,
  modalFrameRooms,
  type ModalFrameStart,
  type ModalTitleSize,
  placeModalFrame,
} from "../../../../ui/layout/modalFrame.ts";
import { textRoleClass } from "../../../../ui/uiTheme.ts";
import { keepPressesFromCanvas } from "../canvasPresses.ts";
import {
  type ActionGroupView,
  type ArrangeAction,
  createActionGroup,
  type DomActionGridContext,
  type DomActionGroupContext,
} from "../controls/actionGroup.ts";
import { type ActionRoot, actionRootOf } from "../controls/actionRoot.ts";
import { clearScroller, markScroller } from "../controls/scroller.ts";
import { guardClicks, listenOutsideTaps, type PressGuard } from "../domPress.ts";
import { focusDefault, focusTarget } from "../focusModality.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { layoutBorderBoxSize } from "../layoutSize.ts";
import { readUnit } from "../viewUnits.ts";
import type { ModalLayer } from "./modalLayer.ts";

// The HTML modal frame (modalFrame.css): a full-area frame root holding the backdrop and the
// card, a role dialog element named by its title or label. The card holds a skin layer the game
// styles (a CSS face or the nine-slice .ui-frame), the header with the title and, while laid out
// with it, the start slot holding the game's start content before the title, the scroll body with
// the game's content, the footer slot with the footer action group (its actions in screen order)
// or the game's own footer, and the game's close control, last in focus order. layout() measures
// the parts and places them by the pure geometry in base px at --ui-unit, or in CSS px on the
// game's grid through its projection, from the card's outer edge, so no part adds padding a game
// cancels. open() puts a card or full-screen frame on top of the game's modal layer in dialog
// isolation, with the backdrop as its only outside target; a page opens without isolation and its
// backdrop is hidden.

export const MODAL_FRAME_CLASS = "ui-modal-frame";
export const MODAL_BACKDROP_CLASS = "ui-modal-backdrop";
export const MODAL_CARD_CLASS = "ui-modal-card";
export const MODAL_SKIN_CLASS = "ui-modal-skin";
export const MODAL_HEADER_CLASS = "ui-modal-header";
export const MODAL_TITLE_CLASS = "ui-modal-title";
export const MODAL_TITLE_ICON_CLASS = "ui-modal-title-icon";
export const MODAL_TITLE_TEXT_CLASS = "ui-modal-title-text";
export const MODAL_START_CLASS = "ui-modal-start";
export const MODAL_END_CLASS = "ui-modal-end";
export const MODAL_LEAD_CLASS = "ui-modal-lead";
export const MODAL_BODY_CLASS = "ui-modal-body";
export const MODAL_CONTENT_CLASS = "ui-modal-content";
export const MODAL_TEXT_CLASS = "ui-modal-text";
export const MODAL_FOOTER_CLASS = "ui-modal-footer";
export const MODAL_CLOSE_CLASS = "ui-modal-close";
export const MODAL_BACKDROP_COVER_ATTRIBUTE = "data-ui-modal-cover";

export interface ModalFrameOptions {
  // The card's id, which the title's (-title) and description's (-text) ids extend.
  readonly id: string;
  // The title, which names the dialog; omit for a frame without one, named by label.
  readonly title?: string;
  // The accessible name (aria-label) of a frame without a title, and only then.
  readonly label?: string;
  // Body text before the game's content, which describes the dialog.
  readonly description?: string;
  // alertdialog for a card the player must answer.
  readonly role?: "alertdialog" | "dialog";
  // Classes added to the card, the skin layer and the title: the game's skin and type.
  readonly cardClassName?: string;
  readonly skinClassName?: string;
  readonly titleClassName?: string;
  // Decorative art before the title's text, such as an item's icon, in the title's first slot,
  // hidden from assistive technology so the dialog's name stays the text. Titled frames only.
  readonly titleIcon?: Element;
  // "viewport" fixes the backdrop over the whole viewport, letterbox bars included, in place of
  // the frame root's box or a placed context.backdrop: the fixed containing block, which a turned
  // page's transformed ancestor supplies. "frame" (the default) keeps it to the frame.
  readonly backdropCover?: "frame" | "viewport";
}

// The pure context. content and backdrop are in base px from the frame root's corner, or with
// project in the game's units, which project maps to CSS px from that corner. Start and end
// content come in the parts; a lead column's width stays in the context.
export type DomModalFrameContext = Omit<ModalFrameContext, "end" | "start">;

// Game content in a header slot: the element the frame holds as the slot's only child, and its
// size in units, each measured (max-content) if omitted.
export type ModalSlotContent = Partial<ModalFrameStart> & { readonly content: HTMLElement };

// The footer group's context, such as its align and middle slot; the frame sets its room,
// variant and, projected, its place.
export type ModalFooterContext = Omit<
  DomActionGroupContext,
  "footerCenterX" | "origin" | "project" | "variant" | "width"
>;

export interface ModalFrameParts {
  // The game's close control, such as a createButton view's element. Required with
  // context.close and only then. The frame keeps it the card's last child.
  readonly close?: HTMLElement;
  // The footer's actions, direct children of footer.element, or the game's own footer: its height
  // in units, its content in footerSlot. Omit for no footer. A hidden action needs no size, and a
  // DomAction list passes as it is. A projected frame projects its kit footer with its own
  // projection.
  readonly footer?:
    | {
        readonly actions: readonly ArrangeAction[];
        readonly context?: ModalFooterContext;
        // Replace the automatic stack with a grid. Only for ordinary rows without edges or a middle.
        readonly fallbackGrid?: Pick<DomActionGridContext, "columns" | "cellWidth">;
      }
    | { readonly height: number };
  // The title's insets and ink offset, and its height in units where the game owns its content
  // (measured otherwise). width sizes the title box to its content, such as a pill: a whole
  // number of units, or "content" for its measured max-content width; either is at most the
  // room. Titled frames only.
  readonly title?: Omit<ModalTitleSize, "height" | "width"> & {
    readonly height?: number;
    readonly width?: number | "content";
  };
  // The body content's natural height in units, without the body's insets; measured if omitted.
  readonly body?: number;
  // The first body content's upward press outset (ModalFrameSizes.bodyOutset).
  readonly bodyOutset?: number;
  // native: the body scrolls its content. game: it neither scrolls nor clips and takes no pan
  // gestures; the game moves and clips its content. Default native.
  readonly scroll?: "game" | "native";
  // The game's start content in the header, such as its resource balances, which the frame holds
  // as the only child of startSlot. Its size in units, each measured (max-content) if omitted; a
  // projected frame takes both from the game. Omit for a header without one: the frame then takes
  // the slot out of the header and the content out of the slot.
  readonly start?: ModalSlotContent;
  // The game's end content in the header, such as dialogue's Skip or a map's tools, which the
  // frame holds as the only child of endSlot, after the title and before the close control. It is
  // sized and taken out as start content is.
  readonly end?: ModalSlotContent;
  // The lead column's content, such as dialogue's portrait and words, with context.lead and only
  // then: the only child of leadSlot, its height in units measured at the column's width if
  // omitted (given on a projected frame).
  readonly lead?: { readonly content: HTMLElement; readonly height?: number };
}

export interface ModalFrameOpen {
  // The game's modal layer. Required for a card or full-screen frame; a page takes none.
  readonly layer?: ModalLayer;
  // The game's one-layer dismissal, the same action as the close control: Escape, P, back and,
  // with outsideTap, a tap on the backdrop call it. It then calls the returned close. Undefined
  // for a card the player must answer. Not for a page.
  readonly close?: () => void;
  // The control focused on open, or undefined for the card itself.
  readonly focus?: HTMLElement;
  // The game's modal input gate: open() takes a scope on it for the frame's life. The scope opens,
  // and the gate notifies its listeners, after the card is on the modal layer (a page: shown)
  // with the focus in it, so a listener reading document.activeElement finds the card. With a
  // pending reveal the scope opens at once, while the card is inert and the focus is where it
  // was.
  readonly input?: ModalInputGate;
  // Controls of the same screen drawn outside the card that stay live with it: the modal layer's
  // live elements, after the card's controls in the focus order. Each must sit above the backdrop
  // to take presses, such as appended to element after the card. Not for a page.
  readonly live?: readonly HTMLElement[];
  // Calls close for a tap on the backdrop (domPress listenOutsideTaps) under the input scope.
  // Requires close and input. Not for a page.
  readonly outsideTap?: {
    readonly tapMaxDistance: number;
    readonly tapGuard?: PressGuard["tapGuard"];
  };
  readonly restore?: () => HTMLElement | null | undefined;
  // False opens a card or full-screen frame off the modal layer as a page opens, its backdrop
  // hidden for the session, such as a panel beside live play. True by default, and false for a
  // page.
  readonly modal?: boolean;
  // The frame's art reveal (imageReady's Reveal): the card takes no input and stays off the modal layer
  // until the reveal settles revealed and the browser paints once more. Then the card goes on the
  // layer and takes the focus, and onPaint runs after. A reveal settled false leaves the card
  // without input. close() cancels it.
  readonly reveal?: { readonly revealed: Promise<boolean>; cancel(): void };
  readonly onPaint?: () => void;
  // The card stays on top of the modal layer's stack and its scope on top of the input gate's
  // (ModalOptions and ModalScopeOptions pinned): a card opened while it shows goes beneath it.
  // Default false. Not for a page.
  readonly pinned?: boolean;
  // Whether the open card pauses play (ModalOptions pausesPlay). Default true. Not for a page.
  readonly pausesPlay?: boolean;
  // Applies domPress guardClicks to the card and each live element with the session as the gate,
  // so a click completes only a press the session admitted and still admits.
  readonly clickGuard?: { readonly tapGuard?: PressGuard["tapGuard"] };
}

// The session is the frame's press gate: it accepts while shown, not inert, enabled, painted and,
// with an input gate, its scope (or for a page, the gate) on top. While it does not, the card is
// inert and hidden from assistive technology, its live elements are inert, and a modal frame is
// off the modal layer; it goes back on when it accepts again. Each state change, gate stack change
// and close cancels the pending press of the action root owning the card and live elements.
export interface ModalFrameSession {
  accepts(): boolean;
  // Capture on press or key down; the check also fails after any state change.
  capture(): () => boolean;
  // Takes the card off the layer, restores the focus to the opener and closes the input scope.
  // Calling it again does nothing.
  close(): void;
  // The input scope while the frame is shown and not inert.
  readonly scope: ModalInputScope | undefined;
  // Leaves input on (true by default) or off, keeping the scope.
  setEnabled(enabled: boolean): void;
  // Inert keeps the frame visible but closes its scope; hidden hides the frame root as well.
  setInert(inert: boolean): void;
  setShown(shown: boolean): void;
}

export interface ModalFrameView {
  // The full-area root the game mounts in one of its modal layer root's children.
  readonly element: HTMLElement;
  readonly backdrop: HTMLElement;
  // The dialog element.
  readonly card: HTMLElement;
  readonly skin: HTMLElement;
  readonly header: HTMLElement;
  // Hidden on a frame without a title.
  readonly title: HTMLElement;
  // The header's start slot, its first child while laid out with start content and out of the
  // frame otherwise. It clips the content to its placed box.
  readonly startSlot: HTMLElement;
  // The header's end slot, after the title while laid out with end content and out of the frame
  // otherwise. It clips the content to its placed box.
  readonly endSlot: HTMLElement;
  // The lead column, between the header and the body while laid out with one and out of the frame
  // otherwise. It scrolls its content when it is taller.
  readonly leadSlot: HTMLElement;
  // The scroll viewport, and the content box inside it the game appends to.
  readonly body: HTMLElement;
  readonly content: HTMLElement;
  // The footer action group. Its measure() shows the footer while it measures, so it works
  // before the first layout.
  readonly footer: ActionGroupView;
  // The footer's room, which holds the action group or the game's own footer.
  readonly footerSlot: HTMLElement;
  // Measures the start content, the title at its room, the content and the footer, then places
  // every part. Throws RangeError on invalid input, before any placement, and when the measured
  // start content leaves the title no room or the measured header and footer exceed the room.
  // Lay out again after the start content, the content, the title, the fonts or the content rect
  // change. units is the layout before projection (frame itself without one), for placing the
  // game's own title, start and footer content.
  layout(
    context: DomModalFrameContext,
    parts?: ModalFrameParts,
  ): {
    // The row or stack arrangement. For a grid, read the reserved box from frame.footer.
    readonly footer?: ActionArrangement<HTMLElement>;
    readonly frame: ModalFrameLayout;
    readonly units: ModalFrameLayout;
  };
  setTitle(title: string): void;
  // Opens the frame as last laid out: a page without the modal layer, anything else on it.
  open(options: ModalFrameOpen): ModalFrameSession;
  dispose(): void;
}

const BOX = ["x", "y", "width", "height"] as const;
const SIDES = ["top", "right", "bottom", "left"] as const;
const MEASURING = "data-ui-modal-measuring";

type Box = Readonly<Record<(typeof BOX)[number], number>>;

// A rect's properties relative to an origin.
function box(name: string, origin: { x: number; y: number }, rect: Box): Record<string, number> {
  const local = { ...rect, x: rect.x - origin.x, y: rect.y - origin.y };
  return Object.fromEntries(BOX.map((field) => [`--ui-modal-${name}-${field}`, local[field]]));
}

function removeProperties(element: HTMLElement, names: readonly string[]): void {
  for (const name of names) {
    element.style.removeProperty(name);
  }
}

// A rounding allowance keeps an exact length from rounding up a whole unit.
function wholeLength(length: number, unit: number): number {
  return Math.max(0, Math.ceil(length / unit - 1e-6));
}

function wholeHeight(element: HTMLElement, unit: number): number {
  return wholeLength(layoutBorderBoxSize(element).height, unit);
}

// Takes a slot out of the frame and the game's content out of the slot.
function releaseSlot(slot: HTMLElement): void {
  slot.remove();
  slot.replaceChildren();
}

// Measure before placing the frame. Use the same layout choice when the footer origin is known.
function measureFooter(
  group: ActionGroupView,
  width: number,
  { actions, context, fallbackGrid }: Extract<ModalFrameParts["footer"], { actions: unknown }>,
): {
  height: number;
  place: (
    position: Pick<DomActionGroupContext, "origin" | "project" | "footerCenterX">,
  ) => ActionArrangement<HTMLElement> | undefined;
} {
  const { middle, ...rest } = context ?? {};
  if (
    fallbackGrid !== undefined &&
    ((rest.axis ?? "auto") !== "auto" ||
      rest.align === "edges" ||
      middle !== undefined ||
      actions.some((action) => action.edge !== undefined))
  ) {
    throw new RangeError(
      "A footer grid fallback requires automatic layout without edges or a middle slot",
    );
  }
  const items = actions.map((action) => ({
    hidden: action.element.hidden !== false,
    key: action.element,
    role: action.role,
    size: action.size,
    ...(action.edge === undefined ? {} : { edge: action.edge }),
    ...(action.locked === undefined ? {} : { locked: action.locked }),
  }));
  const arrangement = arrangeActions(
    { ...rest, ...(middle === undefined ? {} : { middle: middle.size }), variant: "footer", width },
    items,
  );
  if (fallbackGrid !== undefined && arrangement.axis === "stack") {
    const { cellWidth, columns } = fallbackGrid;
    const grid = { ...rest, columns, ...(cellWidth === undefined ? {} : { cellWidth }), width };
    return {
      height: arrangeActionGrid(grid, items).group.height,
      place(position) {
        group.arrangeGrid(
          position.project === undefined ? grid : { ...grid, ...position },
          actions,
        );
        return undefined;
      },
    };
  }
  return {
    height: arrangement.group.height,
    place: (position) =>
      group.arrange({ ...context, ...position, variant: "footer", width }, actions),
  };
}

// Removes the frame's marks from a close control it placed, and takes it out of the card.
function releaseClose(close: HTMLElement): void {
  close.classList.remove(MODAL_CLOSE_CLASS);
  removeProperties(close, [
    ...BOX.map((field) => `--ui-modal-close-${field}`),
    ...SIDES.map((side) => `--ui-modal-close-outset-${side}`),
  ]);
  if (close.parentElement?.classList.contains(MODAL_CARD_CLASS) === true) {
    close.remove();
  }
}

function addClasses(element: HTMLElement, className: string | undefined): void {
  for (const name of (className ?? "").split(/\s+/)) {
    if (name !== "") {
      element.classList.add(name);
    }
  }
}

// Whether the focus can go back to element: connected, focusable and not hidden or inert.
function usable(element: Element | null | undefined): element is HTMLElement {
  return (
    element !== null &&
    element !== undefined &&
    element.isConnected &&
    "focus" in element &&
    element.closest("[hidden], [inert]") === null
  );
}

export function createModalFrame(document: Document, options: ModalFrameOptions): ModalFrameView {
  if (!/^[A-Za-z][\w-]*$/.test(options.id)) {
    throw new RangeError("A modal frame id must be a letter then letters, digits, - or _");
  }
  const titled = options.title !== undefined;
  if (titled === (options.label !== undefined) || options.label?.trim() === "") {
    throw new RangeError("A modal frame takes a title or, without one, a nonempty label");
  }
  if (!titled && options.titleIcon !== undefined) {
    throw new RangeError("A modal frame without a title takes no title icon");
  }
  const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string) => {
    const created = document.createElement(tag);
    created.className = className;
    return created;
  };
  const root = element("div", MODAL_FRAME_CLASS);
  // A press on the frame, its backdrop or its card never reaches the game canvas's engine.
  const releasePresses = keepPressesFromCanvas(root);
  const backdrop = element("div", MODAL_BACKDROP_CLASS);
  if (options.backdropCover === "viewport") {
    backdrop.setAttribute(MODAL_BACKDROP_COVER_ATTRIBUTE, "viewport");
  } else if (options.backdropCover !== undefined && options.backdropCover !== "frame") {
    throw new RangeError("Unknown modal backdrop cover");
  }
  const card = element("section", MODAL_CARD_CLASS);
  addClasses(card, options.cardClassName);
  card.id = options.id;
  card.setAttribute("role", options.role ?? "dialog");
  const skin = element("div", MODAL_SKIN_CLASS);
  addClasses(skin, options.skinClassName);
  skin.setAttribute("aria-hidden", "true");
  const header = element("div", MODAL_HEADER_CLASS);
  const title = element("h2", `${MODAL_TITLE_CLASS} ${textRoleClass("heading")}`);
  addClasses(title, options.titleClassName);
  // With an icon the text has its own slot after it, so setTitle keeps the icon.
  let titleText: HTMLElement = title;
  if (options.title === undefined) {
    card.setAttribute("aria-label", options.label!);
    title.hidden = true;
  } else {
    card.setAttribute("aria-labelledby", `${options.id}-title`);
    title.id = `${options.id}-title`;
    if (options.titleIcon !== undefined) {
      const icon = element("span", MODAL_TITLE_ICON_CLASS);
      icon.setAttribute("aria-hidden", "true");
      icon.append(options.titleIcon);
      titleText = element("span", MODAL_TITLE_TEXT_CLASS);
      title.setAttribute("data-ui-modal-title-icon", "");
      title.append(icon, titleText);
    }
    titleText.textContent = options.title;
  }
  header.append(title);
  const startSlot = element("div", MODAL_START_CLASS);
  const endSlot = element("div", MODAL_END_CLASS);
  const leadSlot = element("div", MODAL_LEAD_CLASS);
  const body = element("div", MODAL_BODY_CLASS);
  const content = element("div", MODAL_CONTENT_CLASS);
  if (options.description !== undefined) {
    const text = element("p", `${MODAL_TEXT_CLASS} ${textRoleClass("body")}`);
    text.id = `${options.id}-text`;
    text.textContent = options.description;
    content.append(text);
    card.setAttribute("aria-describedby", text.id);
  }
  body.append(content);
  const footerSlot = element("div", MODAL_FOOTER_CLASS);
  const group = createActionGroup(document);
  // The footer shows while its actions are measured, even before it is laid out.
  const footer: ActionGroupView = {
    ...group,
    measure(elements) {
      card.setAttribute(MEASURING, "");
      try {
        return group.measure(elements);
      } finally {
        card.removeAttribute(MEASURING);
      }
    },
  };
  footerSlot.append(group.element);
  card.append(skin, header, body, footerSlot);
  root.append(backdrop, card);
  let close: HTMLElement | undefined;
  let session: ModalFrameSession | undefined;
  let laidOut: ModalFrameLayout["variant"] | undefined;
  let hidBackdrop = false;
  let disposed = false;
  const assertLive = () => {
    if (disposed) {
      throw new Error("Modal frame has been disposed");
    }
  };
  // One session: a page or a frame opened with modal false stays off the modal layer, anything
  // else goes on it once eligible, enabled and painted, and leaves it while not.
  const openSession = (openOptions: ModalFrameOpen): ModalFrameSession => {
    const { clickGuard, input, layer, live, outsideTap, pausesPlay, pinned, reveal } = openOptions;
    const modal = openOptions.modal ?? laidOut !== "page";
    if (modal && laidOut === "page") {
      throw new RangeError("A page is not modal");
    }
    if (
      !modal &&
      (layer !== undefined ||
        openOptions.close !== undefined ||
        live !== undefined ||
        outsideTap !== undefined ||
        pinned !== undefined ||
        pausesPlay !== undefined)
    ) {
      throw new RangeError(
        "A page or non-modal frame takes no modal layer, dismissal, live elements, outside taps or stack options",
      );
    }
    if (modal && layer === undefined) {
      throw new RangeError("A modal frame opens on the game's modal layer");
    }
    if (outsideTap !== undefined && (openOptions.close === undefined || input === undefined)) {
      throw new RangeError("Outside taps need the frame's close and an input gate");
    }
    const opener = document.activeElement;
    const hideBackdrop = !modal && !backdrop.hidden;
    if (hideBackdrop) {
      backdrop.hidden = true;
    }
    if (!card.hasAttribute("tabindex")) {
      card.tabIndex = -1;
    }
    let alive = true;
    let shown = true;
    let inert = false;
    let enabled = true;
    let painted = reveal === undefined;
    let revision = 0;
    let wasAccepted = false;
    let focused = false;
    // While a new scope is about to open: it opens on top, so the card owns input meanwhile.
    let opening = false;
    let scope: ModalInputScope | undefined;
    let closeLayer: (() => void) | undefined;
    // The live elements the session made inert, never one the game made inert.
    const marked = new Set<HTMLElement>();
    const eligible = () => alive && shown && !inert;
    // Ends the pending press, hold and press paint of the action root owning the card and each
    // live element. The root and its hold dispatcher end them on window blur and pagehide.
    const cancelPresses = () => {
      const roots = new Set<ActionRoot>();
      for (const element of [card, ...(live ?? [])]) {
        const owner = actionRootOf(element);
        if (owner !== undefined) {
          roots.add(owner);
        }
      }
      for (const owner of roots) {
        owner.cancel();
      }
    };
    const markLive = (accepted: boolean) => {
      for (const element of live ?? []) {
        if (accepted) {
          if (marked.delete(element)) {
            element.inert = false;
          }
        } else if (!element.inert) {
          marked.add(element);
          element.inert = true;
        }
      }
    };
    const owns = () => eligible() && (opening || (scope ?? input)?.accepts() !== false);
    const accepts = () => owns() && enabled && painted;
    const leaveLayer = () => {
      const leave = closeLayer;
      closeLayer = undefined;
      leave?.();
    };
    const sync = () => {
      if (!alive) {
        return;
      }
      const accepted = accepts();
      if (!(eligible() && enabled && painted)) {
        leaveLayer();
      }
      root.hidden = !shown;
      card.inert = !accepted;
      markLive(accepted);
      if (accepted) {
        card.removeAttribute("aria-hidden");
      } else {
        card.setAttribute("aria-hidden", "true");
        const active = document.activeElement;
        if (
          active !== null &&
          active !== card &&
          [card, ...(live ?? [])].some((element) => element.contains(active))
        ) {
          (active as HTMLElement).blur();
        }
      }
      if (modal && accepted && closeLayer === undefined) {
        closeLayer = layer!.open(
          {
            backdrop,
            isolation: "dialog",
            ...(openOptions.close === undefined ? {} : { close: openOptions.close }),
            ...(openOptions.focus === undefined ? {} : { focus: openOptions.focus }),
            ...(live === undefined ? {} : { live }),
            ...(pausesPlay === undefined ? {} : { pausesPlay }),
            ...(pinned === undefined ? {} : { pinned }),
            ...(openOptions.restore === undefined ? {} : { restore: openOptions.restore }),
          },
          card,
        );
      } else if (!modal && accepted && !wasAccepted) {
        focused = focusDefault(openOptions.focus ?? card) || focused;
      }
      wasAccepted = accepted;
    };
    const gate = {
      accepts,
      capture() {
        const accepted = accepts();
        const started = revision;
        const captured = (scope ?? input)?.capture() ?? (() => true);
        return () => accepted && started === revision && captured() && accepts();
      },
    };
    // Opens the scope once sync has put the card on the layer and moved the focus into it, so the
    // gate's listeners read the focus in the card.
    const openScope = (gate: ModalInputGate) => {
      opening = true;
      try {
        sync();
      } finally {
        opening = false;
      }
      scope = pinned === true ? gate.open({ pinned }) : gate.open();
    };
    const stops: (() => void)[] = [];
    const change = () => {
      revision += 1;
      cancelPresses();
      if (!eligible()) {
        const closing = scope;
        scope = undefined;
        closing?.close();
      } else if (scope === undefined && input !== undefined) {
        openScope(input);
      }
      sync();
    };
    if (outsideTap !== undefined) {
      stops.push(
        listenOutsideTaps(
          {
            gate,
            ...(outsideTap.tapGuard === undefined ? {} : { tapGuard: outsideTap.tapGuard }),
          },
          outsideTap.tapMaxDistance,
          openOptions.close!,
          backdrop,
        ),
      );
    }
    if (clickGuard !== undefined) {
      for (const element of [card, ...(live ?? [])]) {
        stops.push(
          guardClicks(
            {
              gate,
              ...(clickGuard.tapGuard === undefined ? {} : { tapGuard: clickGuard.tapGuard }),
            },
            element,
          ),
        );
      }
    }
    if (reveal !== undefined) {
      const page = document.defaultView;
      let frame: number | undefined;
      void reveal.revealed.then((revealed) => {
        if (!alive || !revealed) {
          return;
        }
        const paint = () => {
          if (alive) {
            painted = true;
            sync();
            openOptions.onPaint?.();
          }
        };
        if (typeof page?.requestAnimationFrame === "function") {
          frame = page.requestAnimationFrame(paint);
        } else {
          paint();
        }
      });
      stops.push(() => {
        if (frame !== undefined) {
          page?.cancelAnimationFrame(frame);
        }
        reveal.cancel();
      });
    }
    // Synchronizes at once, and after every change of the gate's stack, which also ends a press.
    if (input === undefined) {
      sync();
    } else {
      openScope(input);
      let subscribed = false;
      stops.push(
        input.subscribe(() => {
          if (subscribed && alive) {
            cancelPresses();
          }
          sync();
        }),
      );
      subscribed = true;
    }
    return {
      accepts,
      capture: gate.capture,
      close() {
        if (!alive) {
          return;
        }
        cancelPresses();
        alive = false;
        session = undefined;
        stops.forEach((stop) => stop());
        // The scope closes first, so a frame below accepts again before the layer restores the
        // focus into it.
        const closing = scope;
        scope = undefined;
        closing?.close();
        leaveLayer();
        root.hidden = false;
        card.inert = false;
        card.removeAttribute("aria-hidden");
        markLive(true);
        if (hideBackdrop) {
          backdrop.hidden = false;
        }
        if (modal || !focused) {
          return;
        }
        // Live chrome the player moved the focus to keeps it.
        const active = document.activeElement;
        if (active !== null && active !== document.body && !card.contains(active)) {
          return;
        }
        if (usable(opener)) {
          focusTarget(opener);
          return;
        }
        const fallback = openOptions.restore?.();
        if (usable(fallback)) {
          focusTarget(fallback);
        }
      },
      get scope() {
        return scope;
      },
      setEnabled(next) {
        if (alive && enabled !== next) {
          enabled = next;
          change();
        }
      },
      setInert(next) {
        if (alive && inert !== next) {
          inert = next;
          change();
        }
      },
      setShown(next) {
        if (alive && shown !== next) {
          shown = next;
          change();
        }
      },
    };
  };
  const view: ModalFrameView = {
    backdrop,
    body,
    card,
    content,
    dispose() {
      if (disposed) {
        return;
      }
      session?.close();
      disposed = true;
      group.dispose();
      releasePresses();
      if (close !== undefined) {
        releaseClose(close);
      }
      releaseSlot(startSlot);
      releaseSlot(endSlot);
      releaseSlot(leadSlot);
    },
    element: root,
    endSlot,
    footer,
    footerSlot,
    header,
    layout(context, parts = {}) {
      assertLive();
      if ((context.close === undefined) !== (parts.close === undefined)) {
        throw new RangeError("A modal close control needs its geometry, and geometry its control");
      }
      if (parts.close !== undefined && (parts.close === card || parts.close.contains(card))) {
        throw new RangeError("The close control must be the game's own element");
      }
      if (!titled && parts.title !== undefined) {
        throw new RangeError("A modal frame without a title takes no title sizes");
      }
      if (parts.scroll !== undefined && parts.scroll !== "native" && parts.scroll !== "game") {
        throw new RangeError("Unknown modal body scroll");
      }
      const pure = context as ModalFrameContext;
      if (pure.start !== undefined || pure.end !== undefined) {
        throw new RangeError("A DOM modal frame takes its header content in parts.start and end");
      }
      if ((context.lead === undefined) !== (parts.lead === undefined)) {
        throw new RangeError("A lead column needs its width and its content");
      }
      const { end, lead, start } = parts;
      const own = [
        backdrop,
        body,
        content,
        endSlot,
        footerSlot,
        group.element,
        header,
        leadSlot,
        skin,
        startSlot,
        title,
      ];
      const contents = [start?.content, end?.content, lead?.content].filter(
        (item): item is HTMLElement => item !== undefined,
      );
      for (const item of contents) {
        if (
          own.includes(item) ||
          item.contains(card) ||
          (parts.close !== undefined && item.contains(parts.close)) ||
          contents.some((other) => other !== item && item.contains(other))
        ) {
          throw new RangeError(
            "Start, end and lead content must each be the game's own element, apart from close",
          );
        }
      }
      const { height: givenTitle, width: titleFit, ...titleRest } = parts.title ?? {};
      if (titleFit !== undefined && titleFit !== "content" && typeof titleFit !== "number") {
        throw new RangeError("A modal title's width is whole units or content");
      }
      const owned =
        parts.footer !== undefined && "height" in parts.footer ? parts.footer : undefined;
      const kit =
        parts.footer !== undefined && "actions" in parts.footer ? parts.footer : undefined;
      const { project } = context;
      if (
        project !== undefined &&
        ((titled && givenTitle === undefined) || parts.body === undefined)
      ) {
        throw new RangeError(
          "A projected modal frame takes its title and body heights from the game",
        );
      }
      if (
        project !== undefined &&
        ([start, end].some(
          (slot) => slot !== undefined && (slot.width === undefined || slot.height === undefined),
        ) ||
          (lead !== undefined && lead.height === undefined) ||
          titleFit === "content")
      ) {
        throw new RangeError(
          "A projected modal frame takes its slot content's and title's sizes from the game",
        );
      }
      if (session !== undefined && (laidOut === "page") !== (context.variant === "page")) {
        throw new RangeError("An open modal frame cannot change between a page and a modal");
      }
      // The pure context with the header content's given sizes, or 0 until measured.
      const givenSize = (slot: ModalSlotContent | undefined) =>
        slot === undefined ? undefined : { height: slot.height ?? 0, width: slot.width ?? 0 };
      const sized = (
        startSize: ModalFrameStart | undefined,
        endSize: ModalFrameStart | undefined,
      ): ModalFrameContext => ({
        ...context,
        ...(startSize === undefined ? {} : { start: startSize }),
        ...(endSize === undefined ? {} : { end: endSize }),
      });
      const padding = context.padding ?? MODAL_FRAME.padding;
      const side = context.insets?.side ?? padding;
      const bleed = context.bleed === true;
      const inset = bleed || parts.footer !== undefined ? 0 : (context.insets?.bottom ?? padding);
      const sizes = (
        title: number,
        titleWidth: number | undefined,
        body: number,
        footerHeight: number | undefined,
        leadHeight: number,
      ) => ({
        ...(parts.bodyOutset === undefined ? {} : { bodyOutset: parts.bodyOutset }),
        body,
        ...(footerHeight === undefined ? {} : { footer: footerHeight }),
        ...(lead === undefined ? {} : { lead: leadHeight }),
        ...(titled
          ? {
              title: {
                ...titleRest,
                height: title,
                ...(titleWidth === undefined ? {} : { width: titleWidth }),
              },
            }
          : {}),
      });
      // Validates the parts before any change; the measured sizes are whole by construction.
      placeModalFrame(
        sized(givenSize(start), givenSize(end)),
        sizes(
          givenTitle ?? 0,
          typeof titleFit === "number" ? titleFit : undefined,
          parts.body ?? 0,
          owned?.height,
          lead?.height ?? 0,
        ),
      );
      // Each header content goes in its slot, the start before the title and the end after it,
      // measured there at max-content. Measured content that leaves the title no room takes a
      // newly added slot out again.
      const attachedStart = startSlot.parentElement === header;
      const attachedEnd = endSlot.parentElement === header;
      const holdSlot = (
        slot: HTMLElement,
        item: ModalSlotContent | undefined,
        placeSlot: () => void,
      ): ModalFrameStart | undefined => {
        if (item === undefined) {
          releaseSlot(slot);
          return undefined;
        }
        if (slot.childNodes.length !== 1 || slot.firstChild !== item.content) {
          slot.replaceChildren(item.content);
        }
        placeSlot();
        if (item.width !== undefined && item.height !== undefined) {
          return { height: item.height, width: item.width };
        }
        const slotUnit = readUnit(card);
        slot.setAttribute(MEASURING, "");
        try {
          const measured = layoutBorderBoxSize(slot);
          return {
            height: item.height ?? wholeLength(measured.height, slotUnit),
            width: item.width ?? wholeLength(measured.width, slotUnit),
          };
        } finally {
          slot.removeAttribute(MEASURING);
        }
      };
      // Moving a slot that is in place would blur its focused content.
      const measuredStart = holdSlot(startSlot, start, () => {
        if (header.firstChild !== startSlot) {
          header.prepend(startSlot);
        }
      });
      const measuredEnd = holdSlot(endSlot, end, () => {
        if (header.lastChild !== endSlot) {
          header.append(endSlot);
        }
      });
      if (lead === undefined) {
        releaseSlot(leadSlot);
      } else {
        if (leadSlot.childNodes.length !== 1 || leadSlot.firstChild !== lead.content) {
          leadSlot.replaceChildren(lead.content);
        }
        if (leadSlot.nextSibling !== body) {
          body.before(leadSlot);
        }
      }
      const placedContext = sized(measuredStart, measuredEnd);
      let rooms: ModalFrameRooms;
      try {
        rooms = modalFrameRooms(placedContext);
      } catch (error) {
        if (!attachedStart) {
          releaseSlot(startSlot);
        }
        if (!attachedEnd) {
          releaseSlot(endSlot);
        }
        throw error;
      }
      // A content-sized title measures its max-content width; either width is at most the room.
      let titleWidth = typeof titleFit === "number" ? titleFit : undefined;
      if (titleFit === "content") {
        title.setAttribute(MEASURING, "");
        try {
          titleWidth = Math.max(1, wholeLength(layoutBorderBoxSize(title).width, readUnit(card)));
        } finally {
          title.removeAttribute(MEASURING);
        }
      }
      const titleBox = Math.min(titleWidth ?? rooms.title, rooms.title);
      const leadWidth = context.lead ?? 0;
      const bodyInsets = bleed
        ? { left: 0, right: 0 }
        : { left: lead === undefined ? side : (context.gap ?? MODAL_FRAME.gap), right: side };
      const footerUnits = kit === undefined ? undefined : measureFooter(group, rooms.footer, kit);
      // The widths and insets first, so the title wraps and the content flows at their rooms.
      if (project === undefined) {
        writeLayoutProperties(
          {
            "--ui-modal-body-width": rooms.card - (lead === undefined ? 0 : side + leadWidth),
            "--ui-modal-card-width": rooms.card,
            "--ui-modal-inset-bottom": inset,
            "--ui-modal-inset-side": side,
            "--ui-modal-title-width": titleBox,
            ...(lead === undefined ? {} : { "--ui-modal-lead-width": leadWidth }),
          },
          card,
        );
        if (lead === undefined && !bleed) {
          removeProperties(card, ["--ui-modal-inset-left", "--ui-modal-inset-right"]);
        } else {
          writeLayoutProperties(
            {
              "--ui-modal-inset-left": bodyInsets.left,
              "--ui-modal-inset-right": bodyInsets.right,
            },
            card,
          );
        }
      }
      const unit = project === undefined ? readUnit(card) : 1;
      const placed = sizes(
        givenTitle ?? (titled ? wholeHeight(title, unit) : 0),
        titleWidth,
        parts.body ?? Math.max(0, wholeHeight(content, unit) - inset),
        owned?.height ?? footerUnits?.height,
        lead === undefined ? 0 : (lead.height ?? wholeHeight(lead.content, unit)),
      );
      const frame = placeModalFrame(placedContext, placed);
      const units =
        project === undefined
          ? frame
          : placeModalFrame({ ...placedContext, project: { x: (x) => x, y: (y) => y } }, placed);
      // The kit footer on the frame's grid, from the footer room's corner in units.
      const projectedFooter =
        project === undefined || units.footer === undefined
          ? undefined
          : footerUnits?.place({ origin: { x: units.footer.x, y: units.footer.y }, project });
      if (close !== undefined && close !== parts.close) {
        releaseClose(close);
      }
      close = parts.close;
      const origin = frame.card;
      writeLayoutProperties(
        {
          ...box("card", { x: 0, y: 0 }, frame.card),
          ...box("header", origin, frame.header),
          ...box("title", frame.header, frame.title),
          ...box("body", origin, frame.body),
          ...(frame.footer === undefined ? {} : box("footer", origin, frame.footer)),
        },
        card,
      );
      if (frame.start !== undefined) {
        writeLayoutProperties(box("start", frame.header, frame.start), startSlot);
      }
      if (frame.end !== undefined) {
        writeLayoutProperties(box("end", frame.header, frame.end), endSlot);
      }
      if (frame.lead !== undefined) {
        writeLayoutProperties(box("lead", origin, frame.lead), leadSlot);
      }
      // A game-owned title's box is as tall as the title; a measured one is its text's height.
      if (givenTitle === undefined) {
        card.style.removeProperty("--ui-modal-title-height");
      } else {
        writeLayoutProperties({ "--ui-modal-title-height": frame.title.height }, card);
      }
      // Projected insets, each side its own edges' distance on the game's grid.
      if (project !== undefined) {
        const { body: unitBody, bodyInset } = units;
        const right = unitBody.x + unitBody.width;
        const end = unitBody.y + unitBody.height;
        writeLayoutProperties(
          {
            "--ui-modal-inset-bottom": project.y(end) - project.y(end - bodyInset.bottom),
            "--ui-modal-inset-left": project.x(unitBody.x + bodyInset.left) - project.x(unitBody.x),
            "--ui-modal-inset-right": project.x(right) - project.x(right - bodyInset.right),
          },
          card,
        );
      }
      root.toggleAttribute("data-ui-modal-projected", project !== undefined);
      if (frame.backdrop === undefined) {
        backdrop.removeAttribute("data-ui-modal-placed");
        removeProperties(
          backdrop,
          BOX.map((field) => `--ui-modal-backdrop-${field}`),
        );
      } else {
        writeLayoutProperties(box("backdrop", { x: 0, y: 0 }, frame.backdrop), backdrop);
        backdrop.setAttribute("data-ui-modal-placed", "");
      }
      // A page leaves covered chrome live, so it has no backdrop.
      if (frame.variant === "page") {
        hidBackdrop ||= !backdrop.hidden;
        backdrop.hidden = true;
      } else if (hidBackdrop) {
        hidBackdrop = false;
        backdrop.hidden = false;
      }
      laidOut = frame.variant;
      card.setAttribute("data-ui-modal-variant", frame.variant);
      card.toggleAttribute("data-ui-modal-scrolls", frame.scrolls);
      card.toggleAttribute("data-ui-modal-bleed", bleed);
      card.toggleAttribute("data-ui-modal-footer", frame.footer !== undefined);
      if (parts.scroll === "game") {
        card.setAttribute("data-ui-modal-scroll", "game");
      } else {
        card.removeAttribute("data-ui-modal-scroll");
      }
      if (close !== undefined && frame.close !== undefined) {
        close.classList.add(MODAL_CLOSE_CLASS);
        if (card.lastElementChild !== close) {
          card.append(close);
        }
        const { outset } = frame.close;
        writeLayoutProperties(
          {
            ...box("close", origin, frame.close.face),
            ...Object.fromEntries(
              SIDES.map((side) => [`--ui-modal-close-outset-${side}`, outset[side]]),
            ),
          },
          close,
        );
      }
      // The lead column, and a body the browser scrolls whose content is taller than its room,
      // are marked while they scroll.
      if (lead === undefined) {
        clearScroller(leadSlot);
      } else {
        markScroller({}, leadSlot);
      }
      if (parts.scroll !== "game" && frame.scrolls) {
        markScroller({}, body);
      } else {
        clearScroller(body);
      }
      // Place the unprojected footer after the slot, so its press context reads the new position.
      const footerArrangement =
        project !== undefined || frame.footer === undefined
          ? projectedFooter
          : footerUnits?.place({
              footerCenterX: frame.card.x + frame.card.width / 2 - frame.footer.x,
            });
      return {
        ...(footerArrangement === undefined ? {} : { footer: footerArrangement }),
        frame,
        units,
      };
    },
    leadSlot,
    open(openOptions) {
      assertLive();
      if (session !== undefined) {
        throw new Error("Modal frame is already open");
      }
      session = openSession(openOptions);
      return session;
    },
    setTitle(text) {
      assertLive();
      if (!titled) {
        throw new Error("A modal frame without a title has none to set");
      }
      titleText.textContent = text;
    },
    skin,
    startSlot,
    title,
  };
  return view;
}
