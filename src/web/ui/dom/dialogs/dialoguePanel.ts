import { type ActionArrangement, arrangeActions } from "../../../../ui/actions/actionGroup.ts";
import type { ButtonSize } from "../../../../ui/actions/buttonLayout.ts";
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
  measureFitActions,
  wrapFaces,
} from "../controls/actionGroup.ts";
import { markScroller } from "../controls/scroller.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { layoutRoom } from "../layoutSize.ts";
import { readUnit } from "../viewUnits.ts";

export const DIALOGUE_PORTRAIT_CLASS = "ui-dialogue-portrait";
export const DIALOGUE_SPEAKER_CLASS = "ui-dialogue-speaker";
export const DIALOGUE_WORDS_CLASS = "ui-dialogue-words";
export const DIALOGUE_LEAD_CLASS = "ui-dialogue-lead";
export const DIALOGUE_CHOICES_CLASS = "ui-dialogue-choices";
export const DIALOGUE_PANEL_CLASS = "ui-dialogue-panel";
export const DIALOGUE_PAGING_CLASS = "ui-dialogue-paging";
export const DIALOGUE_CHOICE_STACK_CLASS = "ui-dialogue-choice-stack";
// Marks a hosted panel's focus region: a key's focus on it draws the modal card's inset focus ring
// (modalFrame.css), and a pointer's or a script's focus after a press draws none.
export const DIALOGUE_REGION_ATTRIBUTE = "data-ui-dialogue-region";
// The lead column's side the portrait takes: the start edge or the end edge.
export type DialogueSide = "end" | "start";

// The speaker's name as a heading: role heading at aria-level, a whole level from 1 to 6, such as
// 2 for the name that heads a conversation region under the page's title. Unset, the name is a
// paragraph.
export interface DialogueSpeakerOptions {
  readonly level?: number;
}

// The choice stack's gap and press areas. It is always a content-sized stack.
export type DialogueChoiceContext = Pick<DomActionGroupContext, "gap" | "press" | "pressOverlap">;

export interface DialogueParts {
  // The lead column's content: the portrait, the speaker's name and the words, in that order.
  readonly lead: HTMLElement;
  readonly portrait: HTMLElement;
  // The speaker's name: a paragraph, or a heading at options.speaker.level.
  readonly speaker: HTMLElement;
  // A paragraph the game fills, announced politely as it changes: its text, or phrasing nodes such
  // as a span carrying a trimmed line. The panel never writes its children.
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
  // room and wraps its label. The stack also fits again after a change in or over it, such as a
  // choice shown or hidden (watchRefits), when the fonts load or the window resizes. Layout throws
  // RangeError as arrange does, such as on an edge.
  setChoices(choices: readonly FitAction[]): void;
  // The choice stack's natural size in whole base px, measured as each layout measures it: as wide
  // as its widest shown face at max-content and as tall as the shown faces stacked at that width
  // with the stack's gap, so a choices column at least that wide lays the stack out at this size.
  // Width and height 0 with no shown choice; undefined before the first setChoices, while the
  // choices have no layout box or while a shown face measures empty. A scrolling column's reserve
  // and any ring room come on top. Such as a choices column sized to its content.
  measureChoices(): ButtonSize | undefined;
}

// The parts in document, the speaker marked as a heading at speaker.level. Throws RangeError on a
// level that is not a whole number from 1 to 6.
function createParts(
  document: Document,
  speaker: DialogueSpeakerOptions,
): Omit<DialogueParts, "measureChoices" | "setChoices"> {
  const { level } = speaker;
  if (level !== undefined && !(Number.isInteger(level) && level >= 1 && level <= 6)) {
    throw new RangeError("A dialogue speaker's heading level is a whole number from 1 to 6");
  }
  const part = (tag: keyof HTMLElementTagNameMap, className: string) => {
    const element = document.createElement(tag);
    element.className = className;
    return element;
  };
  const lead = part("div", DIALOGUE_LEAD_CLASS);
  const portrait = part("div", DIALOGUE_PORTRAIT_CLASS);
  portrait.setAttribute("aria-hidden", "true");
  const name = part("p", `${DIALOGUE_SPEAKER_CLASS} ${textRoleClass("label")}`);
  if (level !== undefined) {
    name.setAttribute("role", "heading");
    name.setAttribute("aria-level", String(level));
  }
  const words = part("p", `${DIALOGUE_WORDS_CLASS} ${textRoleClass("body")}`);
  words.setAttribute("aria-live", "polite");
  lead.append(portrait, name, words);
  const setSide = (side: DialogueSide) => {
    lead.dataset.uiDialogueSide = side;
  };
  setSide("start");
  return {
    choices: part("div", DIALOGUE_CHOICES_CLASS),
    lead,
    portrait,
    setSide,
    speaker: name,
    words,
  };
}

interface ChoiceStack {
  // Arranges the choices in column's room; whether there is a stack and it was arranged.
  fit(): boolean;
  measure(): ButtonSize | undefined;
  setChoices(choices: readonly FitAction[]): void;
  dispose(): void;
}

// The choice stack in column, made on the first setChoices: a content-sized stack fitted by
// bindActionGroupFit, its room the column's content room up to its widest face, so the group is as
// wide as its faces and sits at the column's start edge.
function createChoiceStack(context: DialogueChoiceContext, column: HTMLElement): ChoiceStack {
  let current: readonly FitAction[] = [];
  let stack: { readonly fit: () => unknown; readonly group: ActionGroupView } | undefined;
  const stackContext = () =>
    ({ ...context, axis: "stack", stackWidth: "content", variant: "group" }) as const;
  return {
    dispose() {
      stack?.group.dispose();
      stack?.group.element.remove();
    },
    fit: () => stack !== undefined && stack.fit() !== undefined,
    // The fit's measure, arranged at the widest face, so the stack's box is the faces' alone.
    measure() {
      if (stack === undefined || column.getClientRects().length === 0) {
        return undefined;
      }
      const measured = measureFitActions(stack.group, current);
      const shown = measured.filter((size): size is ButtonSize => size !== undefined);
      if (shown.some(({ height, width }) => height === 0 || width === 0)) {
        return undefined;
      }
      if (shown.length === 0) {
        return { height: 0, width: 0 };
      }
      const width = Math.max(...shown.map((size) => size.width));
      const { group } = arrangeActions(
        { ...stackContext(), width },
        current.map(({ edge, element, locked, role }, index) => ({
          hidden: measured[index] === undefined,
          key: element,
          role,
          size: measured[index],
          ...(edge === undefined ? {} : { edge }),
          ...(locked === undefined ? {} : { locked }),
        })),
      );
      return { height: group.height, width };
    },
    setChoices(choices) {
      if (stack === undefined) {
        const group = createActionGroup(column.ownerDocument, {
          className: DIALOGUE_CHOICE_STACK_CLASS,
        });
        column.append(group.element);
        const binding = bindActionGroupFit(
          {
            context: stackContext,
            room: (shown) =>
              Math.min(
                layoutRoom("content", readUnit(column), column),
                Math.max(0, ...shown.map(({ width }) => width)),
              ),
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
// group while shown, at most row across: a face wider than the row takes the row's width and wraps
// its label, at the height group measures it there, so the row stacks with each face across it.
// A hidden one is not measured and takes no size, so it takes no place.
function pagingActions(
  context: { readonly group: Pick<ActionGroupView, "element" | "measure">; readonly row: number },
  previous: HTMLElement,
  next: HTMLElement,
): readonly ArrangeAction[] {
  const { group, row } = context;
  const sized = (element: HTMLElement) =>
    element.hidden ? {} : { size: group.measure([element])[0]! };
  return wrapFaces(group, row, [
    { edge: "start", element: previous, role: "secondary", ...sized(previous) },
    { edge: "end", element: next, role: "primary", ...sized(next) },
  ]);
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
  readonly speaker?: DialogueSpeakerOptions;
  // The element the game focuses for the conversation, such as its dialog region around the host,
  // marked with DIALOGUE_REGION_ATTRIBUTE so a key's focus on it draws the modal card's inset focus
  // ring. Default the panel element, for a game that gives the panel a tabindex and focuses it.
  readonly region?: HTMLElement;
}

// The hosted panel's room, in whole units at the host's --ui-unit.
export interface HostedDialogueContext {
  // The panel's width: the host's content room across, such as a card's body width.
  readonly width: number;
  // The lead column's width.
  readonly lead: number;
  // Between the lead column and the choices and paging. Default MODAL_FRAME.gap.
  readonly gap?: number;
  // Between the choices and the paging row under them. Default gap.
  readonly rowGap?: number;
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
  // across the paging width in a paging host, a face wider than that row taking its width and
  // wrapping its label, arranges the choice stack in the choices' room and
  // marks the lead column and choices that scroll. Lay out again after the page, the widths, the
  // buttons' visibility or the fonts change. Throws RangeError on lengths that are not whole
  // units, leave the paging row no room, or a paging width without a paging host or the reverse.
  // With a paging host the lead column may take the whole width, leaving no choices column.
  layout(context: HostedDialogueContext): ActionArrangement<HTMLElement>;
  // Removes the panel and the paging row from their hosts and the mark from the region, and
  // releases the paging group. The buttons stay the game's.
  dispose(): void;
}

// The dialogue panel's parts in host, a container in a card or frame the game already has, such as
// a modal frame's body content. The panel fills the host's width; with a definite height, the lead
// column and the choices each scroll their content when taller. With options.pagingHost the paging
// row fills that host instead, such as a compact top panel whose Previous and Next sit on a row
// across the view's bottom. options.region, or the panel, takes the keyboard-only inset focus ring.
// Load modalFrame.css and actionGroup.css.
export function createHostedDialoguePanel(
  options: HostedDialoguePanelOptions,
  host: HTMLElement,
): HostedDialoguePanelView {
  const { choiceStack = {}, next, pagingHost, previous, region, speaker = {} } = options;
  if (next === previous) {
    throw new RangeError("Previous and Next must be distinct buttons");
  }
  const document = host.ownerDocument;
  const parts = createParts(document, speaker);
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
  const focusRegion = region ?? element;
  focusRegion.setAttribute(DIALOGUE_REGION_ATTRIBUTE, "");
  return {
    ...parts,
    dispose() {
      stack.dispose();
      paging.dispose();
      paging.element.remove();
      element.remove();
      focusRegion.removeAttribute(DIALOGUE_REGION_ATTRIBUTE);
    },
    element,
    layout(context) {
      const { gap = MODAL_FRAME.gap, lead, paging: pagingWidth, width } = context;
      const { rowGap = gap } = context;
      const room = width - lead - gap;
      const hosted = pagingHost !== undefined;
      if (hosted !== (pagingWidth !== undefined)) {
        throw new RangeError("A hosted dialogue panel takes a paging width with a paging host");
      }
      const row = pagingWidth ?? room;
      if (
        ![gap, lead, row, rowGap, width].every(Number.isInteger) ||
        gap < 0 ||
        rowGap < 0 ||
        lead < 1 ||
        room < 0 ||
        row < 1
      ) {
        throw new RangeError(
          "A hosted dialogue panel needs whole lengths with room beside its lead",
        );
      }
      const actions = pagingActions({ group: paging, row }, previous, next);
      writeLayoutProperties(
        {
          "--ui-dialogue-lead": lead,
          "--ui-dialogue-panel-gap": gap,
          "--ui-dialogue-panel-row-gap": rowGap,
        },
        element,
      );
      const arrangement = paging.arrange({ variant: "footer", width: row }, actions);
      markScroller({}, parts.lead);
      stack.fit();
      markScroller({ fit: stack.fit }, parts.choices);
      return arrangement;
    },
    measureChoices: stack.measure,
    paging,
    setChoices: stack.setChoices,
  };
}
