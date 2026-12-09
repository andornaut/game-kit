import type { ActionArrangement } from "../../../../ui/actions/actionGroup.ts";
import { MODAL_FRAME } from "../../../../ui/layout/modalFrame.ts";
import { textRoleClass } from "../../../../ui/uiTheme.ts";
import {
  ACTION_CLASS,
  type ActionGroupView,
  type ArrangeAction,
  bindActionGroupFit,
  createActionGroup,
  type DomActionGroupContext,
  type FitAction,
} from "../controls/actionGroup.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { readUnit } from "../viewUnits.ts";
import {
  createModalFrame,
  type DomModalFrameContext,
  type ModalFrameOptions,
  type ModalFrameParts,
  type ModalFrameView,
} from "./modalFrame.ts";

// A dialogue panel, framed or hosted, from one set of parts: the speaker's portrait, name and
// words in a lead column at the start side, the choices beside it, and Previous and Next under
// the choices at the row's start and end edges with no page count. Framed (createDialoguePanel),
// it is a modal frame (modalFrame.css): the lead column is the frame's, the choices its body,
// Previous and Next its footer, Skip the header's end slot at the top right and the game's close
// control last in focus order, so focus runs Skip, the lead column, the choices, Previous, Next,
// then the close control. Hosted (createHostedDialoguePanel), the same parts fill a container in
// a card or frame the game already has, which keeps its own header, footer and close; focus runs
// the lead column, the choices, Previous, then Next; a paging host the game gives takes Previous
// and Next out of the panel to the game's place for them. The game's buttons (createButton) decide
// their own visibility: a hidden Previous, Next or Skip takes no place. setSide puts the portrait
// on the speaker's side of the lead column, page by page. setChoices puts the page's choices in a
// content-sized stack each layout measures and arranges in the choices' room. Each layout marks a scroll column whose
// content is taller than it (the lead column and the choices, or the framed panel's lead column
// and body) with DIALOGUE_SCROLLS_ATTRIBUTE: it reserves --ui-dialogue-scroll-reserve at its end
// for the scroll track, and a column without a focusable control of its own, such as the words,
// takes a place in the Tab order so a keyboard can scroll it.

export const DIALOGUE_PORTRAIT_CLASS = "ui-dialogue-portrait";
export const DIALOGUE_SPEAKER_CLASS = "ui-dialogue-speaker";
export const DIALOGUE_WORDS_CLASS = "ui-dialogue-words";
export const DIALOGUE_LEAD_CLASS = "ui-dialogue-lead";
export const DIALOGUE_CHOICES_CLASS = "ui-dialogue-choices";
export const DIALOGUE_PANEL_CLASS = "ui-dialogue-panel";
export const DIALOGUE_PAGING_CLASS = "ui-dialogue-paging";
export const DIALOGUE_CHOICE_STACK_CLASS = "ui-dialogue-choice-stack";
// On a scroll column while its content is taller than it.
export const DIALOGUE_SCROLLS_ATTRIBUTE = "data-ui-dialogue-scrolls";

// The controls that take the focus themselves, so a scroll column holding one needs no tab stop.
const FOCUSABLE =
  "a[href], button, input, select, textarea, [contenteditable], [tabindex]:not([tabindex='-1'])";

// The scroll columns the panel put in the Tab order, and only those it takes out again.
const tabStops = new WeakSet<HTMLElement>();

// Marks column with DIALOGUE_SCROLLS_ATTRIBUTE while its content is taller than it, measured
// without the reserve first, then with it; fit places the column's content again after each
// change of the reserve. A scrolling column without a focusable control and without a tabindex of
// the game's takes tabindex 0, which it loses once it no longer scrolls.
function markScrolling(column: HTMLElement, fit: () => void = () => undefined): void {
  if (column.hasAttribute(DIALOGUE_SCROLLS_ATTRIBUTE)) {
    column.removeAttribute(DIALOGUE_SCROLLS_ATTRIBUTE);
    fit();
  }
  const scrolls = column.scrollHeight > column.clientHeight + 1;
  if (scrolls) {
    column.setAttribute(DIALOGUE_SCROLLS_ATTRIBUTE, "");
    fit();
  }
  const owned = tabStops.has(column);
  if (owned || !column.hasAttribute("tabindex")) {
    if (scrolls && column.querySelector(FOCUSABLE) === null) {
      column.tabIndex = 0;
      tabStops.add(column);
    } else if (owned) {
      column.removeAttribute("tabindex");
      tabStops.delete(column);
    }
  }
}

// The lead column's side the portrait takes: the start edge or the end edge.
export type DialogueSide = "end" | "start";

// The choice stack's gap and press areas. It is always a content-sized stack.
export type DialogueChoiceContext = Pick<DomActionGroupContext, "gap" | "press" | "pressOverlap">;

export interface DialoguePanelOptions extends ModalFrameOptions {
  // The game's Previous (secondary) and Next (primary) buttons, and an optional Skip.
  readonly previous: HTMLElement;
  readonly next: HTMLElement;
  readonly skip?: HTMLElement;
  // The choice stack's gap and press areas (setChoices). Default the standard gap and HIT_RULE.
  readonly choiceStack?: DialogueChoiceContext;
}

// The frame's context with the lead column's width, in the frame's units.
export type DialoguePanelContext = DomModalFrameContext & { readonly lead: number };

// The parts the panel does not own: the close control and the title's placement, plus Skip's size
// where the game gives it (measured otherwise) and the lead and body heights for a projected
// frame.
export type DialoguePanelParts = Pick<
  ModalFrameParts,
  "body" | "bodyOutset" | "close" | "scroll" | "title"
> & {
  readonly lead?: number;
  readonly skip?: { readonly height?: number; readonly width?: number };
};

// The parts both mounts share.
export interface DialogueParts {
  // The lead column's content: the portrait, the speaker's name and the words, in that order.
  readonly lead: HTMLElement;
  readonly portrait: HTMLElement;
  readonly speaker: HTMLElement;
  // Announced politely as it changes.
  readonly words: HTMLElement;
  // The page's choices, stacked: the game's own content, or the choice stack (setChoices).
  readonly choices: HTMLElement;
  // Puts the portrait at side of the lead column (data-ui-dialogue-side), "start" until set, such
  // as the speaker's side for each page. The game's stylesheet places the speaker and words by it.
  setSide(side: DialogueSide): void;
  // Puts the page's choices in the choice stack: an action group (DIALOGUE_CHOICE_STACK_CLASS)
  // appended to choices on the first call, holding each choice's element (its face) and nothing
  // else. Each layout measures the shown faces at max-content (each FitAction's measure or size,
  // as bindActionGroupFit takes them) and stacks them from the choices' start edge, the secondary
  // ones in the caller's order and at most one primary last, in focus order too, each as wide as
  // the widest and the group as wide as its faces; a face wider than the choices' room takes the
  // room and wraps its label. The stack also fits again when a choice is shown or hidden, the fonts
  // load or the window resizes. Layout throws RangeError as arrange does, such as on an edge.
  setChoices(choices: readonly FitAction[]): void;
}

export interface DialoguePanelView extends DialogueParts {
  readonly frame: ModalFrameView;
  // Measures the shown Previous and Next, lays the frame out, arranges the choice stack in the
  // body (laying the frame out again at its height) and marks the lead column and body that
  // scroll. Lay out again after the page, the buttons' visibility, the fonts or the content
  // rect change.
  layout(
    context: DialoguePanelContext,
    parts?: DialoguePanelParts,
  ): ReturnType<ModalFrameView["layout"]>;
  dispose(): void;
}

function distinct(buttons: readonly HTMLElement[]): void {
  if (new Set(buttons).size !== buttons.length) {
    throw new RangeError("Previous, Next and Skip are distinct buttons");
  }
}

function createParts(document: Document): Omit<DialogueParts, "setChoices"> {
  const part = (tag: keyof HTMLElementTagNameMap, className: string) => {
    const element = document.createElement(tag);
    element.className = className;
    return element;
  };
  const lead = part("div", DIALOGUE_LEAD_CLASS);
  const portrait = part("div", DIALOGUE_PORTRAIT_CLASS);
  portrait.setAttribute("aria-hidden", "true");
  const speaker = part("p", `${DIALOGUE_SPEAKER_CLASS} ${textRoleClass("label")}`);
  const words = part("p", `${DIALOGUE_WORDS_CLASS} ${textRoleClass("body")}`);
  words.setAttribute("aria-live", "polite");
  lead.append(portrait, speaker, words);
  const setSide = (side: DialogueSide) => {
    lead.dataset.uiDialogueSide = side;
  };
  setSide("start");
  return { choices: part("div", DIALOGUE_CHOICES_CLASS), lead, portrait, setSide, speaker, words };
}

// The room across element's content in whole base px at its --ui-unit, rounded down.
function contentRoom(element: HTMLElement): number {
  const style = element.ownerDocument.defaultView!.getComputedStyle(element);
  const inner =
    element.clientWidth -
    (Number.parseFloat(style.paddingLeft) || 0) -
    (Number.parseFloat(style.paddingRight) || 0);
  return Math.max(0, Math.floor(inner / readUnit(element) + 1e-6));
}

interface ChoiceStack {
  // Arranges the choices in column's room; whether there is a stack and it was arranged.
  fit(): boolean;
  setChoices(choices: readonly FitAction[]): void;
  dispose(): void;
}

// The choice stack in column, made on the first setChoices: a content-sized stack fitted by
// bindActionGroupFit, its room the column's content room up to its widest face, so the group is as
// wide as its faces and sits at the column's start edge.
function createChoiceStack(context: DialogueChoiceContext, column: HTMLElement): ChoiceStack {
  let current: readonly FitAction[] = [];
  let stack: { readonly fit: () => unknown; readonly group: ActionGroupView } | undefined;
  return {
    dispose() {
      stack?.group.dispose();
      stack?.group.element.remove();
    },
    fit: () => stack !== undefined && stack.fit() !== undefined,
    setChoices(choices) {
      if (stack === undefined) {
        const group = createActionGroup(column.ownerDocument, {
          className: DIALOGUE_CHOICE_STACK_CLASS,
        });
        column.append(group.element);
        const binding = bindActionGroupFit(
          {
            context: () => ({ ...context, axis: "stack", stackWidth: "content", variant: "group" }),
            room: (shown) =>
              Math.min(contentRoom(column), Math.max(0, ...shown.map(({ width }) => width))),
            width: "row",
            wrap: true,
          },
          group,
          () => current,
        );
        stack = { fit: () => binding.fit(), group };
      }
      current = choices;
      // Each face carries the action class from the start, so it measures at max-content rather
      // than at the width of the stack's last arrangement.
      for (const { element } of choices) {
        element.classList.add(ACTION_CLASS);
      }
      stack.group.element.replaceChildren(...choices.map(({ element }) => element));
    },
  };
}

// Previous at the row's start edge (secondary) and Next at its end (primary), each measured by
// group while shown. A hidden one is not measured and takes no size, so it takes no place.
function pagingActions(
  group: Pick<ActionGroupView, "measure">,
  previous: HTMLElement,
  next: HTMLElement,
): readonly ArrangeAction[] {
  const sized = (element: HTMLElement) =>
    element.hidden ? {} : { size: group.measure([element])[0]! };
  return [
    { edge: "start", element: previous, role: "secondary", ...sized(previous) },
    { edge: "end", element: next, role: "primary", ...sized(next) },
  ];
}

export function createDialoguePanel(
  document: Document,
  options: DialoguePanelOptions,
): DialoguePanelView {
  const { choiceStack = {}, next, previous, skip, ...frameOptions } = options;
  distinct(skip === undefined ? [next, previous] : [next, previous, skip]);
  const frame = createModalFrame(document, frameOptions);
  const parts = createParts(document);
  const stack = createChoiceStack(choiceStack, parts.choices);
  frame.content.append(parts.choices);
  frame.footer.element.append(previous, next);
  return {
    ...parts,
    dispose() {
      stack.dispose();
      frame.dispose();
    },
    frame,
    layout(context, layoutParts = {}) {
      const { lead: leadHeight, skip: skipSize, ...frameParts } = layoutParts;
      const shownSkip = skip !== undefined && !skip.hidden;
      const place = () =>
        frame.layout(context, {
          ...frameParts,
          ...(shownSkip ? { end: { content: skip, ...skipSize } } : {}),
          footer: { actions: pagingActions(frame.footer, previous, next) },
          lead: {
            content: parts.lead,
            ...(leadHeight === undefined ? {} : { height: leadHeight }),
          },
        });
      // The body's width comes from the frame, and the frame's height from the arranged choices.
      let laidOut = place();
      if (stack.fit()) {
        laidOut = place();
      }
      markScrolling(frame.leadSlot);
      markScrolling(frame.body, stack.fit);
      return laidOut;
    },
    setChoices: stack.setChoices,
  };
}

export interface HostedDialoguePanelOptions {
  // The game's Previous (secondary) and Next (primary) buttons. The host places any Skip.
  readonly previous: HTMLElement;
  readonly next: HTMLElement;
  // A container the game places for the paging row, such as a row across the view's bottom
  // outside the panel. Unset, the paging row is the panel's, under the choices.
  readonly pagingHost?: HTMLElement;
  // The choice stack's gap and press areas (setChoices). Default the standard gap and HIT_RULE.
  readonly choiceStack?: DialogueChoiceContext;
}

// The hosted panel's room, in whole units at the host's --ui-unit.
export interface HostedDialogueContext {
  // The panel's width: the host's content room across, such as a card's body width.
  readonly width: number;
  // The lead column's width.
  readonly lead: number;
  // Between the lead column and the choices and paging, and between the choices and the paging.
  // Default MODAL_FRAME.gap, as in the framed panel.
  readonly gap?: number;
  // The paging row's width in its paging host, which it needs; without a paging host the row
  // takes the room beside the lead column.
  readonly paging?: number;
}

export interface HostedDialoguePanelView extends DialogueParts {
  // The panel, the host's last child: the lead column beside the choices over the paging row, or
  // beside the choices alone with a paging host.
  readonly element: HTMLElement;
  // The paging row's action group, holding Previous and Next: the panel's last child, or the
  // paging host's.
  readonly paging: ActionGroupView;
  // Measures the shown Previous and Next and places them in the room beside the lead column, or
  // across the paging width in a paging host, arranges the choice stack in the choices' room and
  // marks the lead column and choices that scroll. Lay out again after the page, the widths, the
  // buttons' visibility or the fonts change. Throws RangeError on lengths that are not whole
  // units, leave the paging row no room, or a paging width without a paging host or the reverse.
  // With a paging host the lead column may take the whole width, leaving no choices column.
  layout(context: HostedDialogueContext): ActionArrangement<HTMLElement>;
  // Removes the panel and the paging row from their hosts and releases the paging group. The
  // buttons stay the game's.
  dispose(): void;
}

// The dialogue panel's parts in host, a container in a card or frame the game already has, such as
// a modal frame's body content. The panel fills the host's width; with a definite height, the lead
// column and the choices each scroll their content when taller. With options.pagingHost the paging
// row fills that host instead, such as a compact top panel whose Previous and Next sit on a row
// across the view's bottom. Load modalFrame.css and actionGroup.css.
export function createHostedDialoguePanel(
  options: HostedDialoguePanelOptions,
  host: HTMLElement,
): HostedDialoguePanelView {
  const { choiceStack = {}, next, pagingHost, previous } = options;
  distinct([next, previous]);
  const document = host.ownerDocument;
  const parts = createParts(document);
  const stack = createChoiceStack(choiceStack, parts.choices);
  const element = document.createElement("div");
  element.className = DIALOGUE_PANEL_CLASS;
  const paging = createActionGroup(document, { className: DIALOGUE_PAGING_CLASS });
  paging.element.append(previous, next);
  element.append(parts.lead, parts.choices);
  if (pagingHost === undefined) {
    element.append(paging.element);
  } else {
    element.dataset.uiDialoguePaging = "hosted";
    pagingHost.append(paging.element);
  }
  host.append(element);
  return {
    ...parts,
    dispose() {
      stack.dispose();
      paging.dispose();
      paging.element.remove();
      element.remove();
    },
    element,
    layout(context) {
      const { gap = MODAL_FRAME.gap, lead, paging: pagingWidth, width } = context;
      const room = width - lead - gap;
      const hosted = pagingHost !== undefined;
      if (hosted !== (pagingWidth !== undefined)) {
        throw new RangeError("A hosted dialogue panel takes a paging width with a paging host");
      }
      const row = pagingWidth ?? room;
      if (
        ![gap, lead, row, width].every(Number.isInteger) ||
        gap < 0 ||
        lead < 1 ||
        room < 0 ||
        row < 1
      ) {
        throw new RangeError(
          "A hosted dialogue panel needs whole lengths with room beside its lead",
        );
      }
      const actions = pagingActions(paging, previous, next);
      writeLayoutProperties(
        { "--ui-dialogue-lead": lead, "--ui-dialogue-panel-gap": gap },
        element,
      );
      const arrangement = paging.arrange({ variant: "footer", width: row }, actions);
      markScrolling(parts.lead);
      stack.fit();
      markScrolling(parts.choices, stack.fit);
      return arrangement;
    },
    paging,
    setChoices: stack.setChoices,
  };
}
