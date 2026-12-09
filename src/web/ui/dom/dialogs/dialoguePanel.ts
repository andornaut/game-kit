import { textRoleClass } from "../../../../ui/uiTheme.ts";
import {
  createModalFrame,
  type DomModalFrameContext,
  type ModalFrameOptions,
  type ModalFrameParts,
  type ModalFrameView,
} from "./modalFrame.ts";

// A dialogue panel on a modal frame (modalFrame.css): the speaker's
// portrait, name and words in the frame's lead column, the choices in its body, Previous and
// Next in its footer at the row's start and end edges with no page count, Skip in the header's
// end slot at the top right, and the game's close control last in focus order. Focus runs Skip,
// the lead column, the choices, Previous, Next, then the close control. The game's buttons
// (createButton) decide their own visibility: a hidden Previous, Next or Skip takes no place.

export const DIALOGUE_PORTRAIT_CLASS = "ui-dialogue-portrait";
export const DIALOGUE_SPEAKER_CLASS = "ui-dialogue-speaker";
export const DIALOGUE_WORDS_CLASS = "ui-dialogue-words";
export const DIALOGUE_LEAD_CLASS = "ui-dialogue-lead";
export const DIALOGUE_CHOICES_CLASS = "ui-dialogue-choices";

export interface DialoguePanelOptions extends ModalFrameOptions {
  // The game's Previous (secondary) and Next (primary) buttons, and an optional Skip.
  readonly previous: HTMLElement;
  readonly next: HTMLElement;
  readonly skip?: HTMLElement;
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

export interface DialoguePanelView {
  readonly frame: ModalFrameView;
  // The lead column's content: the portrait, the speaker's name and the words, in that order.
  readonly lead: HTMLElement;
  readonly portrait: HTMLElement;
  readonly speaker: HTMLElement;
  // Announced politely as it changes.
  readonly words: HTMLElement;
  // The body's content box for the page's choices.
  readonly choices: HTMLElement;
  // Measures Previous and Next and lays the frame out. Lay out again after the page, the
  // buttons' visibility, the fonts or the content rect change.
  layout(
    context: DialoguePanelContext,
    parts?: DialoguePanelParts,
  ): ReturnType<ModalFrameView["layout"]>;
  dispose(): void;
}

export function createDialoguePanel(
  document: Document,
  options: DialoguePanelOptions,
): DialoguePanelView {
  const { next, previous, skip, ...frameOptions } = options;
  const buttons = skip === undefined ? [next, previous] : [next, previous, skip];
  if (new Set(buttons).size !== buttons.length) {
    throw new RangeError("Previous, Next and Skip are three distinct buttons");
  }
  const frame = createModalFrame(document, frameOptions);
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
  const choices = part("div", DIALOGUE_CHOICES_CLASS);
  frame.content.append(choices);
  frame.footer.element.append(previous, next);
  return {
    choices,
    dispose: () => frame.dispose(),
    frame,
    layout(context, parts = {}) {
      const { lead: leadHeight, skip: skipSize, ...frameParts } = parts;
      const [previousSize, nextSize] = frame.footer.measure([previous, next]);
      const shownSkip = skip !== undefined && !skip.hidden;
      return frame.layout(context, {
        ...frameParts,
        ...(shownSkip ? { end: { content: skip, ...skipSize } } : {}),
        footer: {
          actions: [
            { edge: "start", element: previous, role: "secondary", size: previousSize! },
            { edge: "end", element: next, role: "primary", size: nextSize! },
          ],
        },
        lead: { content: lead, ...(leadHeight === undefined ? {} : { height: leadHeight }) },
      });
    },
    lead,
    portrait,
    speaker,
    words,
  };
}
