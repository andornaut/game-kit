// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import { createDialoguePanel } from "./dialoguePanel.ts";

function sized(element: HTMLElement, size: { height: number; width: number }): void {
  vi.spyOn(element, "getClientRects").mockReturnValue([size] as unknown as DOMRectList);
  const read = window.getComputedStyle.bind(window);
  const previous = vi.mocked(window.getComputedStyle).getMockImplementation?.() ?? read;
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === element
      ? ({
          boxSizing: "border-box",
          height: `${size.height}px`,
          width: `${size.width}px`,
        } as CSSStyleDeclaration)
      : previous(target, pseudo),
  );
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function panel() {
  const button = (name: string) => {
    const element = document.createElement("button");
    element.textContent = name;
    return element;
  };
  const [previous, next, skip, close] = ["Previous", "Next", "Skip", "Close"].map(button);
  const view = createDialoguePanel(document, {
    id: "talk",
    label: "Conversation",
    next: next!,
    previous: previous!,
    skip: skip!,
  });
  document.body.append(view.frame.element);
  sized(previous!, { height: 48, width: 100 });
  sized(next!, { height: 48, width: 80 });
  sized(view.frame.endSlot, { height: 32, width: 60 });
  sized(view.frame.content, { height: 120, width: 0 });
  return { close: close!, next: next!, previous: previous!, skip: skip!, view };
}

const CONTEXT = {
  close: { face: { height: 24, width: 24, x: 6, y: 6 } },
  content: { height: 540, width: 960, x: 0, y: 0 },
  families: { large: 688 },
  family: "large",
  lead: 240,
} as const;

describe("createDialoguePanel", () => {
  it("holds the speaker in the lead column and orders focus Skip, choices, pager, close", () => {
    const { close, next, previous, skip, view } = panel();
    const choice = document.createElement("button");
    view.choices.append(choice);
    const { frame } = view.layout(CONTEXT, { close, lead: 200 });
    expect([...view.lead.children]).toEqual([view.portrait, view.speaker, view.words]);
    expect(view.words.getAttribute("aria-live")).toBe("polite");
    expect(view.portrait.getAttribute("aria-hidden")).toBe("true");
    expect([...view.frame.card.querySelectorAll("button")]).toEqual([
      skip,
      choice,
      previous,
      next,
      close,
    ]);
    // Previous at the row's start edge and Next at its end: 688 - 16 - 240 - 8 - 16 = 408 room.
    expect(frame.footer?.width).toBe(408);
    expect(frame.end).toMatchObject({ height: 32, width: 60 });
    expect(frame.footer!.x).toBe(frame.card.x + 16 + 240 + 8);
  });

  it("drops a hidden Skip from the header", () => {
    const { close, skip, view } = panel();
    skip.hidden = true;
    const { frame } = view.layout(CONTEXT, { close, lead: 200 });
    expect(frame.end).toBeUndefined();
    expect(view.frame.endSlot.isConnected).toBe(false);
  });

  it("refuses a button used twice", () => {
    const button = document.createElement("button");
    expect(() =>
      createDialoguePanel(document, { id: "talk", label: "Talk", next: button, previous: button }),
    ).toThrow(RangeError);
  });
});
