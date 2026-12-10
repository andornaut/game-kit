// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { SCROLLS_ATTRIBUTE } from "../../../../ui/focusKeys.ts";
import {
  createDialoguePanel,
  createHostedDialoguePanel,
  DIALOGUE_CHOICE_STACK_CLASS,
  DIALOGUE_PAGING_CLASS,
  DIALOGUE_PANEL_CLASS,
  DIALOGUE_REGION_ATTRIBUTE,
} from "./dialoguePanel.ts";

// Gives element a layout box of size while it is shown. A hidden element has none, as in a
// browser, so it measures empty.
function sized(element: HTMLElement, size: { height: number; width: number }): void {
  vi.spyOn(element, "getClientRects").mockImplementation(
    () => (element.hidden ? [] : [size]) as unknown as DOMRectList,
  );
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

// Gives button a layout box of natural size, and of height wrapped and the width it is held at
// while a style width holds it narrower, as its label wraps there.
function wrapping(
  button: HTMLElement,
  natural: { height: number; width: number },
  wrapped: number,
): void {
  vi.spyOn(button, "getClientRects").mockReturnValue([natural] as unknown as DOMRectList);
  const read = window.getComputedStyle.bind(window);
  const previous = vi.mocked(window.getComputedStyle).getMockImplementation?.() ?? read;
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) => {
    if (target !== button) {
      return previous(target, pseudo);
    }
    const held = button.style.width;
    return {
      boxSizing: "border-box",
      height: `${held === "" ? natural.height : wrapped}px`,
      width: held === "" ? `${natural.width}px` : held,
    } as CSSStyleDeclaration;
  });
}

// Gives column a viewport height and a content height, which the scroll reserve makes reserved
// taller, as narrower text wraps to more lines.
function overflow(column: HTMLElement, height: { content: number; reserved?: number }): void {
  Object.defineProperty(column, "clientHeight", { configurable: true, value: 100 });
  Object.defineProperty(column, "scrollHeight", {
    configurable: true,
    get: () =>
      column.hasAttribute(SCROLLS_ATTRIBUTE) ? (height.reserved ?? height.content) : height.content,
  });
}

// Gives the choices column a layout box width CSS px across, less reserve CSS px while the column
// scrolls (its end padding). At the default --ui-unit of 1 these are base px.
function room(column: HTMLElement, width: number, reserve = 0): void {
  vi.spyOn(column, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  const read = window.getComputedStyle.bind(window);
  const previous = vi.mocked(window.getComputedStyle).getMockImplementation?.() ?? read;
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === column
      ? ({
          borderLeftWidth: "0px",
          borderRightWidth: "0px",
          boxSizing: "border-box",
          getPropertyValue: (name: string) => previous(target, pseudo).getPropertyValue(name),
          height: "100px",
          paddingLeft: "0px",
          paddingRight: column.hasAttribute(SCROLLS_ATTRIBUTE) ? `${reserve}px` : "0px",
          width: `${width}px`,
        } as unknown as CSSStyleDeclaration)
      : previous(target, pseudo),
  );
}

// Choice buttons of the given widths, 48 tall.
function choiceButtons(widths: readonly number[]): HTMLButtonElement[] {
  return widths.map((width, index) => {
    const button = document.createElement("button");
    button.textContent = `Choice ${index + 1}`;
    sized(button, { height: 48, width });
    return button;
  });
}

// An arranged action's face as its group wrote it, in base px.
function face(element: HTMLElement) {
  const read = (field: string) => Number(element.style.getPropertyValue(`--ui-action-${field}`));
  return { height: read("height"), width: read("width"), x: read("x"), y: read("y") };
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

  it("lays out a first page, its hidden Previous unmeasured, with Next alone at the end edge", () => {
    const { close, next, previous, view } = panel();
    previous.hidden = true;
    const { frame } = view.layout(CONTEXT, { close, lead: 200 });
    expect(frame.card.width).toBe(688);
    expect(frame.footer?.width).toBe(408);
    expect(next.style.getPropertyValue("--ui-action-x")).toBe(String(408 - 80));
    expect(previous.style.getPropertyValue("--ui-action-width")).toBe("");
    previous.hidden = false;
    view.layout(CONTEXT, { close, lead: 200 });
    expect(previous.style.getPropertyValue("--ui-action-width")).toBe("100");
    expect(next.style.getPropertyValue("--ui-action-x")).toBe(String(408 - 80));
  });

  it("wraps a Next wider than the footer's room at its width, stacking Previous over it", () => {
    const { close, next, view } = panel();
    wrapping(next, { height: 48, width: 500 }, 96);
    const { footer, frame } = view.layout(CONTEXT, { close, lead: 200 });
    expect(footer?.axis).toBe("stack");
    // Each face across the 408 room, Previous over the wrapped Next, 8 apart.
    expect(footer?.actions[0]).toMatchObject({ face: { height: 48, width: 408, x: 0, y: 0 } });
    expect(footer?.actions[1]).toMatchObject({ face: { height: 96, width: 408, x: 0, y: 56 } });
    expect(frame.footer?.height).toBe(152);
    expect(next.style.width).toBe("");
  });

  it("puts the portrait on the speaker's side, page by page", () => {
    const { view } = panel();
    expect(view.lead.dataset.uiDialogueSide).toBe("start");
    view.setSide("end");
    expect(view.lead.dataset.uiDialogueSide).toBe("end");
    view.setSide("start");
    expect(view.lead.dataset.uiDialogueSide).toBe("start");
  });

  it("marks the lead column and body that scroll, the lead column in the Tab order", () => {
    const { close, view } = panel();
    const choice = document.createElement("button");
    view.choices.append(choice);
    overflow(view.frame.leadSlot, { content: 300 });
    overflow(view.frame.body, { content: 240 });
    view.layout(CONTEXT, { close, lead: 200 });
    expect(view.frame.leadSlot.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(view.frame.leadSlot.tabIndex).toBe(0);
    // The choices take the focus themselves, which scrolls them into view.
    expect(view.frame.body.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(view.frame.body.getAttribute("tabindex")).toBe("-1");
    overflow(view.frame.leadSlot, { content: 80 });
    view.layout(CONTEXT, { close, lead: 200 });
    expect(view.frame.leadSlot.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(view.frame.leadSlot.hasAttribute("tabindex")).toBe(false);
  });

  it("stacks the choices in the body and lays the frame out at the stack's height", () => {
    const { close, view } = panel();
    const [ask, leave] = choiceButtons([120, 90]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: leave!, role: "primary" },
    ]);
    const stack = view.choices.querySelector(`.${DIALOGUE_CHOICE_STACK_CLASS}`)!;
    expect([...stack.children]).toEqual([ask, leave]);
    room(view.choices, 400);
    const layout = vi.spyOn(view.frame, "layout");
    view.layout(CONTEXT, { close, lead: 200 });
    expect(layout).toHaveBeenCalledTimes(2);
    expect(face(ask!)).toEqual({ height: 48, width: 120, x: 0, y: 0 });
    expect(face(leave!)).toEqual({ height: 48, width: 120, x: 0, y: 56 });
    expect([...view.frame.card.querySelectorAll("button")].slice(1, 3)).toEqual([ask, leave]);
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

  it("marks the speaker as a heading at the level given, a paragraph by default", () => {
    const [previous, next] = [document.createElement("button"), document.createElement("button")];
    const options = { id: "talk", label: "Talk", next, previous };
    const plain = createDialoguePanel(document, options).speaker;
    expect(plain.tagName).toBe("P");
    expect(plain.hasAttribute("role")).toBe(false);
    expect(plain.hasAttribute("aria-level")).toBe(false);
    const heading = createDialoguePanel(document, { ...options, speaker: { level: 3 } }).speaker;
    expect(heading.getAttribute("role")).toBe("heading");
    expect(heading.getAttribute("aria-level")).toBe("3");
    for (const level of [0, 7, 2.5]) {
      expect(() => createDialoguePanel(document, { ...options, speaker: { level } })).toThrow(
        RangeError,
      );
    }
  });
});

describe("createHostedDialoguePanel", () => {
  // A card's body content holding the panel, with the card's own footer action after it.
  function hosted() {
    const button = (name: string) => {
      const element = document.createElement("button");
      element.textContent = name;
      return element;
    };
    const [previous, next, undock] = ["Previous", "Next", "Undock"].map(button);
    const card = document.createElement("div");
    const host = document.createElement("div");
    card.append(host, undock!);
    document.body.append(card);
    const view = createHostedDialoguePanel({ next: next!, previous: previous! }, host);
    sized(previous!, { height: 48, width: 100 });
    sized(next!, { height: 48, width: 80 });
    return { card, host, next: next!, previous: previous!, undock: undock!, view };
  }

  it("fills the host with the framed panel's parts and no header, footer or close", () => {
    const { card, host, next, previous, undock, view } = hosted();
    const choice = document.createElement("button");
    view.choices.append(choice);
    expect(host.lastElementChild).toBe(view.element);
    expect(view.element.className).toBe(DIALOGUE_PANEL_CLASS);
    expect([...view.element.children]).toEqual([view.lead, view.choices, view.paging.element]);
    expect(view.paging.element.classList.contains(DIALOGUE_PAGING_CLASS)).toBe(true);
    expect([...view.lead.children]).toEqual([view.portrait, view.speaker, view.words]);
    expect(view.words.getAttribute("aria-live")).toBe("polite");
    expect(view.portrait.getAttribute("aria-hidden")).toBe("true");
    expect(card.querySelector(".ui-modal-header, .ui-modal-footer, .ui-modal-close")).toBeNull();
    expect([...card.querySelectorAll("button")]).toEqual([choice, previous, next, undock]);
  });

  it("places Previous and Next at the paging row's edges beside the lead column", () => {
    const { next, previous, view } = hosted();
    // 600 - 200 - 8 = 392 room beside the lead column.
    const paging = view.layout({ lead: 200, width: 600 });
    expect(paging.group.width).toBe(392);
    const [back, forward] = paging.actions;
    expect(back).toMatchObject({ face: { width: 100, x: 0 }, key: previous });
    expect(forward).toMatchObject({ face: { width: 80, x: 312 }, key: next });
    expect(view.element.style.getPropertyValue("--ui-dialogue-lead")).toBe("200");
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-gap")).toBe("8");
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-row-gap")).toBe("8");
    next.hidden = true;
    expect(view.layout({ gap: 16, lead: 200, width: 600 }).actions[1]).toMatchObject({
      hidden: true,
    });
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-gap")).toBe("16");
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-row-gap")).toBe("16");
    // A row gap of its own between the choices and the paging row leaves the room across alone.
    expect(view.layout({ gap: 16, lead: 200, rowGap: 8, width: 600 }).group.width).toBe(384);
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-gap")).toBe("16");
    expect(view.element.style.getPropertyValue("--ui-dialogue-panel-row-gap")).toBe("8");
  });

  it("wraps a Next wider than the paging row at its width, the row stacking across it", () => {
    const { next, previous, view } = hosted();
    wrapping(next, { height: 48, width: 500 }, 96);
    // 600 - 200 - 8 = 392 room beside the lead column.
    const paging = view.layout({ lead: 200, width: 600 });
    expect(paging.axis).toBe("stack");
    expect(paging.actions[0]).toMatchObject({
      face: { height: 48, width: 392, x: 0, y: 0 },
      key: previous,
    });
    expect(paging.actions[1]).toMatchObject({
      face: { height: 96, width: 392, x: 0, y: 56 },
      key: next,
    });
    previous.hidden = true;
    expect(view.layout({ lead: 200, width: 600 }).actions[1]).toMatchObject({
      face: { height: 96, width: 392, x: 0, y: 0 },
    });
  });

  it("lays out a first page, its hidden Previous unmeasured, with Next alone at the end", () => {
    const { next, previous, view } = hosted();
    previous.hidden = true;
    const paging = view.layout({ lead: 200, width: 600 });
    expect(paging.actions[0]).toEqual({ hidden: true, key: previous, role: "secondary" });
    expect(paging.actions[1]).toMatchObject({ face: { width: 80, x: 312 }, key: next });
  });

  it("refuses lengths that leave the choices no room", () => {
    const { view } = hosted();
    expect(() => view.layout({ lead: 200, width: 208 })).toThrow(RangeError);
    expect(() => view.layout({ lead: 200.5, width: 600 })).toThrow(RangeError);
    expect(() => view.layout({ lead: 200, rowGap: -1, width: 600 })).toThrow(RangeError);
    expect(() => view.layout({ lead: 200, rowGap: 0.5, width: 600 })).toThrow(RangeError);
  });

  it("leaves the host on dispose, keeping the game's buttons", () => {
    const { host, next, view } = hosted();
    view.layout({ lead: 200, width: 600 });
    view.dispose();
    expect(host.childElementCount).toBe(0);
    expect(next.classList.contains("ui-action")).toBe(false);
  });

  it("marks the panel, or the game's region, for the modal card's keyboard-only focus ring", () => {
    const { host, view } = hosted();
    expect(view.element.hasAttribute(DIALOGUE_REGION_ATTRIBUTE)).toBe(true);
    expect(host.hasAttribute(DIALOGUE_REGION_ATTRIBUTE)).toBe(false);
    const region = document.createElement("section");
    const regionHost = document.createElement("div");
    region.append(regionHost);
    const [previous, next] = ["Previous", "Next"].map((name) => {
      const button = document.createElement("button");
      button.textContent = name;
      return button;
    });
    const regioned = createHostedDialoguePanel(
      { next: next!, previous: previous!, region },
      regionHost,
    );
    expect(region.hasAttribute(DIALOGUE_REGION_ATTRIBUTE)).toBe(true);
    expect(regioned.element.hasAttribute(DIALOGUE_REGION_ATTRIBUTE)).toBe(false);
    regioned.dispose();
    expect(region.hasAttribute(DIALOGUE_REGION_ATTRIBUTE)).toBe(false);
    // The region shares the modal card's rules: no ring without a key, the inset ring with one.
    const css = readFileSync(join(import.meta.dirname, "modalFrame.css"), "utf8").replace(
      /\s+/g,
      " ",
    );
    const mark = `[${DIALOGUE_REGION_ATTRIBUTE}]`;
    expect(css).toContain(
      `:where( .ui-modal-card:focus:not(:focus-visible), ${mark}:focus:not(:focus-visible) ) { outline: none; }`,
    );
    expect(css).toContain(
      `:where(.ui-modal-card:focus-visible, ${mark}:focus-visible) { --ui-modal-focus-depth:`,
    );
  });

  it("refuses a button used twice", () => {
    const button = document.createElement("button");
    const host = document.createElement("div");
    expect(() => createHostedDialoguePanel({ next: button, previous: button }, host)).toThrow(
      RangeError,
    );
  });

  it("marks the speaker as a heading at the level given, a paragraph by default", () => {
    const { view } = hosted();
    expect(view.speaker.tagName).toBe("P");
    expect(view.speaker.hasAttribute("role")).toBe(false);
    const [previous, next] = [document.createElement("button"), document.createElement("button")];
    const host = document.createElement("div");
    const { speaker } = createHostedDialoguePanel({ next, previous, speaker: { level: 2 } }, host);
    expect(speaker.getAttribute("role")).toBe("heading");
    expect(speaker.getAttribute("aria-level")).toBe("2");
    expect(() =>
      createHostedDialoguePanel({ next, previous, speaker: { level: 0 } }, host),
    ).toThrow(RangeError);
    expect(host.childElementCount).toBe(1);
  });

  it("marks a scrolling column, measured without its reserve, and puts the words in Tab order", () => {
    const { view } = hosted();
    // 120 fits without the reserve; the reserve is measured only once the column scrolls.
    overflow(view.lead, { content: 120, reserved: 140 });
    overflow(view.choices, { content: 80, reserved: 140 });
    view.layout({ lead: 200, width: 600 });
    expect(view.lead.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(view.lead.tabIndex).toBe(0);
    expect(view.choices.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(view.choices.hasAttribute("tabindex")).toBe(false);
    // A page whose words fit drops the reserve and the tab stop.
    overflow(view.lead, { content: 90, reserved: 110 });
    view.layout({ lead: 200, width: 600 });
    expect(view.lead.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(view.lead.hasAttribute("tabindex")).toBe(false);
  });

  it("keeps the game's own tabindex and a column with a control out of the Tab order", () => {
    const { view } = hosted();
    view.lead.tabIndex = -1;
    const choice = document.createElement("button");
    view.choices.append(choice);
    overflow(view.lead, { content: 300 });
    overflow(view.choices, { content: 300 });
    view.layout({ lead: 200, width: 600 });
    expect(view.lead.getAttribute("tabindex")).toBe("-1");
    expect(view.choices.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(view.choices.getAttribute("tabindex")).toBe("-1");
    overflow(view.lead, { content: 80 });
    view.layout({ lead: 200, width: 600 });
    expect(view.lead.getAttribute("tabindex")).toBe("-1");
  });

  it("stacks the choices from the column's start edge as wide as the widest", () => {
    const { card, next, previous, view } = hosted();
    expect(view.choices.childElementCount).toBe(0);
    const [ask, trade, leave] = choiceButtons([120, 160, 90]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: leave!, role: "primary" },
      { element: trade!, role: "secondary" },
    ]);
    room(view.choices, 392);
    view.layout({ lead: 200, width: 600 });
    const stack = view.choices.firstElementChild as HTMLElement;
    expect(stack.className).toContain(DIALOGUE_CHOICE_STACK_CLASS);
    expect(view.choices.childElementCount).toBe(1);
    expect(stack.style.getPropertyValue("--ui-action-group-width")).toBe("160");
    // The secondary choices in order, then the primary last, STACK_BUTTON_GAP apart, and focus
    // in the same order.
    expect(face(ask!)).toEqual({ height: 48, width: 160, x: 0, y: 0 });
    expect(face(trade!)).toEqual({ height: 48, width: 160, x: 0, y: 56 });
    expect(face(leave!)).toEqual({ height: 48, width: 160, x: 0, y: 112 });
    expect([...card.querySelectorAll("button")].slice(0, 5)).toEqual([
      ask,
      trade,
      leave,
      previous,
      next,
    ]);
  });

  it("measures the choice stack's natural size, as the layout arranges it in room enough", () => {
    const { view } = hosted();
    expect(view.measureChoices()).toBeUndefined();
    const [ask, trade, leave] = choiceButtons([120, 160, 90]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: trade!, role: "secondary" },
      { element: leave!, role: "primary" },
    ]);
    // No layout box for the choices.
    vi.spyOn(view.choices, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    expect(view.measureChoices()).toBeUndefined();
    // Natural even in a room narrower than the widest face: three 48 faces, 8 apart.
    room(view.choices, 100);
    expect(view.measureChoices()).toEqual({ height: 160, width: 160 });
    room(view.choices, 392);
    view.layout({ lead: 200, width: 600 });
    const stack = view.choices.firstElementChild as HTMLElement;
    expect(stack.style.getPropertyValue("--ui-action-group-width")).toBe("160");
    expect(face(leave!).y + face(leave!).height).toBe(160);
    // A hidden choice takes no place; none shown measures empty.
    trade!.hidden = true;
    expect(view.measureChoices()).toEqual({ height: 104, width: 120 });
    ask!.hidden = true;
    leave!.hidden = true;
    expect(view.measureChoices()).toEqual({ height: 0, width: 0 });
    view.dispose();
  });

  it("measures the framed panel's choice stack the same way", () => {
    const { view } = panel();
    const [ask, leave] = choiceButtons([140, 90]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: leave!, role: "primary" },
    ]);
    room(view.choices, 300);
    expect(view.measureChoices()).toEqual({ height: 104, width: 140 });
  });

  it("wraps a choice wider than the room, and refits in the room the scroll reserve leaves", () => {
    const { view } = hosted();
    const [ask, trade] = choiceButtons([120, 160]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: trade!, role: "secondary" },
    ]);
    room(view.choices, 150, 12);
    view.layout({ lead: 200, width: 600 });
    expect(face(trade!).width).toBe(150);
    overflow(view.choices, { content: 300 });
    view.layout({ lead: 200, width: 600 });
    expect(view.choices.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(face(ask!).width).toBe(138);
    expect(face(trade!).width).toBe(138);
  });

  it("keeps a choice unwrapped in a column sized to its units at a non-integer unit", () => {
    const { view } = hosted();
    // The landscape phone's unit, 402 / 360: a 251.8 CSS px face measures 226 units.
    const unit = 402 / 360;
    const [ask, leave] = choiceButtons([251.8, 90]);
    view.setChoices([
      { element: ask!, role: "secondary" },
      { element: leave!, role: "primary" },
    ]);
    for (const element of [view.choices, view.choices.firstElementChild as HTMLElement]) {
      element.style.setProperty("--ui-unit", String(unit));
    }
    room(view.choices, 400);
    expect(view.measureChoices()!.width).toBe(226);
    // 226 units resolve to 252.367 CSS px, which layout keeps to 1/64 px (252.359): a whole-px
    // width of 252 would leave 225.
    room(view.choices, Math.floor(226 * unit * 64) / 64);
    view.layout({ lead: 200, width: 600 });
    expect(face(ask!).width).toBe(226);
    // One unit narrower, the face takes the room and wraps.
    room(view.choices, 225 * unit);
    view.layout({ lead: 200, width: 600 });
    expect(face(ask!).width).toBe(225);
  });

  it("replaces the choices page by page and leaves the column on dispose", () => {
    const { host, view } = hosted();
    const [ask, trade] = choiceButtons([120, 160]);
    view.setChoices([{ element: ask!, role: "secondary" }]);
    const stack = view.choices.firstElementChild!;
    view.setChoices([{ element: trade!, role: "primary" }]);
    expect(view.choices.firstElementChild).toBe(stack);
    expect([...stack.children]).toEqual([trade]);
    // A new page's face measures at max-content, not at the last arrangement's width.
    expect(trade!.classList.contains("ui-action")).toBe(true);
    room(view.choices, 392);
    view.layout({ lead: 200, width: 600 });
    expect(face(trade!).width).toBe(160);
    view.dispose();
    expect(host.childElementCount).toBe(0);
    expect(stack.isConnected).toBe(false);
  });

  it("refuses a choice with a footer edge", () => {
    const { view } = hosted();
    const [ask] = choiceButtons([120]);
    view.setChoices([{ edge: "end", element: ask!, role: "secondary" }]);
    room(view.choices, 392);
    expect(() => view.layout({ lead: 200, width: 600 })).toThrow(RangeError);
    // Its refit after the choices changed would refuse them too.
    view.dispose();
  });

  it("keeps the game's line in the words through layout and paging", () => {
    const { view } = hosted();
    const line = document.createElement("span");
    line.textContent = "The path home runs past the old mill.";
    view.words.replaceChildren(line);
    view.setSide("end");
    view.layout({ lead: 200, width: 600 });
    expect([...view.words.childNodes]).toEqual([line]);
    expect(view.words.tagName).toBe("P");
    expect(view.words.getAttribute("aria-live")).toBe("polite");
    view.words.textContent = "A plain line.";
    view.layout({ lead: 200, width: 600 });
    expect(view.words.textContent).toBe("A plain line.");
  });

  it("sets the portrait's side on the lead column", () => {
    const { view } = hosted();
    expect(view.lead.dataset.uiDialogueSide).toBe("start");
    view.setSide("end");
    expect(view.lead.dataset.uiDialogueSide).toBe("end");
  });

  // Chibi's compact top panel: 480 across with no choices column, its paging row 688 across the
  // view's bottom in the game's own container.
  function paged() {
    const button = (name: string) => {
      const element = document.createElement("button");
      element.textContent = name;
      return element;
    };
    const [previous, next] = ["Previous", "Next"].map(button);
    const host = document.createElement("div");
    const pagingHost = document.createElement("div");
    document.body.append(host, pagingHost);
    const view = createHostedDialoguePanel({ next: next!, pagingHost, previous: previous! }, host);
    sized(previous!, { height: 48, width: 100 });
    sized(next!, { height: 48, width: 80 });
    return { host, next: next!, pagingHost, previous: previous!, view };
  }

  it("puts the paging row in a paging host across its own width", () => {
    const { host, next, pagingHost, previous, view } = paged();
    expect([...view.element.children]).toEqual([view.lead, view.choices]);
    expect(view.element.dataset.uiDialoguePaging).toBe("hosted");
    expect(pagingHost.lastElementChild).toBe(view.paging.element);
    expect([...document.querySelectorAll("button")]).toEqual([previous, next]);
    const paging = view.layout({ gap: 0, lead: 480, paging: 688, width: 480 });
    expect(paging.group.width).toBe(688);
    expect(paging.actions[0]).toMatchObject({ face: { width: 100, x: 0 }, key: previous });
    expect(paging.actions[1]).toMatchObject({ face: { width: 80, x: 608 }, key: next });
    previous.hidden = true;
    expect(view.layout({ gap: 0, lead: 480, paging: 688, width: 480 }).actions[1]).toMatchObject({
      face: { x: 608 },
      key: next,
    });
    view.dispose();
    expect(host.childElementCount).toBe(0);
    expect(pagingHost.childElementCount).toBe(0);
  });

  it("takes a paging width exactly when it has a paging host", () => {
    expect(() => paged().view.layout({ lead: 200, width: 600 })).toThrow(RangeError);
    expect(() => paged().view.layout({ gap: 0, lead: 480, paging: 0, width: 480 })).toThrow(
      RangeError,
    );
    expect(() => paged().view.layout({ gap: 8, lead: 480, paging: 688, width: 480 })).toThrow(
      RangeError,
    );
    expect(() => hosted().view.layout({ lead: 200, paging: 688, width: 600 })).toThrow(RangeError);
  });

  it("lays the lead column beside the choices over the paging row at --ui-unit", () => {
    const css = readFileSync(join(import.meta.dirname, "modalFrame.css"), "utf8");
    const rule = /:where\(\.ui-dialogue-panel\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("--ui-modal-length: calc(var(--ui-unit, 1) * 1px);");
    expect(rule).toContain("calc(var(--ui-dialogue-lead) * var(--ui-modal-length))");
    expect(rule).toContain(
      "row-gap: calc(var(--ui-dialogue-panel-row-gap) * var(--ui-modal-length));",
    );
    expect(rule).toContain(
      "column-gap: calc(var(--ui-dialogue-panel-gap) * var(--ui-modal-length));",
    );
    expect(css).toMatch(
      /:where\(\.ui-dialogue-panel\[data-ui-dialogue-paging="hosted"\]\) \{\s*grid-template-rows: minmax\(0, 1fr\);/,
    );
    expect(css).toMatch(
      /:where\(\.ui-dialogue-lead\[data-ui-dialogue-side="end"\] > \.ui-dialogue-portrait\) \{\s*align-self: flex-end;/,
    );
  });
});
