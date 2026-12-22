// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../../input/modalInput.ts";
import { SCROLLS_ATTRIBUTE } from "../../../../ui/focusKeys.ts";
import { colourProperty } from "../../../../ui/uiTheme.ts";
import { createPressContext } from "../controls/actionGroup.ts";
import { createActionRoot } from "../controls/actionRoot.ts";
import { trackInputModality } from "../focusModality.ts";
import {
  createModalFrame,
  MODAL_BACKDROP_COVER_ATTRIBUTE,
  MODAL_BODY_CLASS,
  MODAL_CLOSE_CLASS,
  MODAL_END_CLASS,
  MODAL_FOOTER_CLASS,
  MODAL_HEADER_CLASS,
  MODAL_LEAD_CLASS,
  MODAL_SKIN_CLASS,
  MODAL_START_CLASS,
  type ModalFrameView,
} from "./modalFrame.ts";
import { createModalLayer } from "./modalLayer.ts";

const PLAIN = {
  content: { height: 540, width: 960, x: 0, y: 0 },
  families: { large: 688, medium: 500, small: 400 },
  family: "medium",
} as const;
const CONTEXT = { ...PLAIN, close: { face: { height: 24, width: 24, x: 6, y: 6 } } } as const;
const ODD_FOOTER = {
  ...PLAIN,
  content: { ...PLAIN.content, x: 23 },
  families: { ...PLAIN.families, medium: 501 },
  insets: { side: 18 },
} as const;

const value = (element: HTMLElement, name: string) => element.style.getPropertyValue(name);

function layoutBox(
  element: HTMLElement,
  size: { readonly height: number; readonly width: number },
  measured?: () => void,
): void {
  vi.spyOn(element, "getClientRects").mockImplementation(() => {
    measured?.();
    return [size] as unknown as DOMRectList;
  });
  const computed = vi.mocked(window.getComputedStyle);
  const read = computed.getMockImplementation?.() ?? window.getComputedStyle.bind(window);
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === element
      ? ({
          boxSizing: "border-box",
          height: `${size.height}px`,
          width: `${size.width}px`,
        } as CSSStyleDeclaration)
      : read(target, pseudo),
  );
}

const boxAt = (element: HTMLElement, left: number, top: number, width: number, height: number) =>
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    height,
    left,
    top,
    width,
  } as DOMRect);

function height(element: HTMLElement, px: number): void {
  layoutBox(element, { height: px, width: 0 });
}

// A UI root with a HUD layer holding the opener and a card layer holding the frame, its close
// control and its footer actions.
function page() {
  const root = document.createElement("div");
  const hud = document.createElement("div");
  const opener = document.createElement("button");
  hud.append(opener);
  const cards = document.createElement("div");
  root.append(hud, cards);
  document.body.append(root);
  const frame = createModalFrame(document, {
    cardClassName: "game-card",
    description: "Leave the walk?",
    id: "leave",
    skinClassName: "ui-frame",
    title: "Leave",
  });
  const close = document.createElement("button");
  close.setAttribute("aria-label", "Close");
  const stay = document.createElement("button");
  const leave = document.createElement("button");
  frame.footer.element.append(stay, leave);
  cards.append(frame.element);
  return { cards, close, frame, hud, leave, opener, root, stay };
}

function layOut(frame: ModalFrameView, parts: ReturnType<typeof page>) {
  height(frame.title, 28);
  height(frame.content, 100);
  return frame.layout(CONTEXT, {
    close: parts.close,
    footer: {
      actions: [
        { element: parts.stay, role: "secondary", size: { height: 48, width: 80 } },
        { element: parts.leave, role: "primary", size: { height: 48, width: 90 } },
      ],
    },
  });
}

afterEach(() => {
  document.body.replaceChildren();
  trackInputModality(document)();
  vi.restoreAllMocks();
});

describe("automatic footer grid fallback", () => {
  const context = { ...CONTEXT, content: { height: 360, width: 720, x: 0, y: 0 } };
  function menu(primary = 95) {
    const { close, frame, root } = page();
    const actions = [141, 86, 96, 123, primary].map((width, index) => ({
      element: document.createElement("button"),
      role: index === 4 ? ("primary" as const) : ("secondary" as const),
      size: { height: 48, width },
      locked: index === 4,
    }));
    const buttons = actions.map(({ element }) => element);
    // Put the primary first in the input and DOM to exercise screen ordering.
    const unordered = [actions[4]!, ...actions.slice(0, 4)];
    frame.footer.element.replaceChildren(...unordered.map(({ element }) => element));
    const footer = {
      actions: unordered,
      fallbackGrid: { cellWidth: "row-fill", columns: 2 },
    } as const;
    const parts = { body: 0, bodyOutset: 12, close, footer, title: { height: 24 } };
    return { buttons, frame, parts, root };
  }

  it.each([95, 76])(
    "pins five actions with a centred %i-unit primary and keeps only the body scrollable",
    (width) => {
      const { buttons, frame, parts } = menu(width);
      const layout = frame.layout(context, parts);
      expect(layout.footer).toBeUndefined();
      expect(layout.frame).toMatchObject({
        card: { height: 246 },
        header: { height: 62 },
        footer: { height: 160, width: 468 },
        scrolls: false,
      });
      expect(
        buttons.map((button) =>
          ["x", "y", "width", "height"].map((field) =>
            Number(value(button, `--ui-action-${field}`)),
          ),
        ),
      ).toEqual([
        [0, 0, 226, 48],
        [242, 0, 226, 48],
        [0, 56, 226, 48],
        [242, 56, 226, 48],
        [Math.floor((468 - width) / 2), 112, width, 48],
      ]);
      const tall = frame.layout(context, { ...parts, body: 300 }).frame;
      expect(tall).toMatchObject({
        card: { height: 328 },
        body: { height: 82 },
        footer: { height: 160 },
        scrolls: true,
      });
      expect(tall.footer!.y + 160).toBe(tall.card.y + 328 - 16);
      expect(tall.footer!.y - 12).toBeGreaterThanOrEqual(
        tall.close!.press.y + tall.close!.press.height + 8,
      );
    },
  );

  it("keeps focus through exact row fit, overflow and hidden actions, with X last", () => {
    const { buttons, frame, parts, root } = menu();
    const fit = (width: number) =>
      frame.layout({ ...context, families: { medium: width + 32 } }, parts);
    expect(fit(605).footer?.axis).toBe("row");
    const layer = createModalLayer(root);
    const session = frame.open({ close: vi.fn(), focus: buttons[0]!, layer });
    expect(fit(604).frame.footer?.height).toBe(160);
    expect(document.activeElement).toBe(buttons[0]);
    const order = ["Tab", "ArrowRight", "Tab", "Tab", "Tab", "Tab"].map((key) => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key }),
      );
      return document.activeElement;
    });
    expect(order).toEqual([...buttons.slice(1), parts.close, buttons[0]]);
    buttons[3]!.hidden = true;
    expect(fit(468).footer?.axis).toBe("row");
    expect(value(buttons[3]!, "--ui-action-x")).toBe("");
    expect(document.activeElement).toBe(buttons[0]);
    session.close();
    layer.dispose();
  });

  it("takes the grid from a visible action count where the row fits", () => {
    const { buttons, frame, parts } = menu();
    const wide = { ...context, families: { medium: 612 + 32 } };
    const fallbackGrid = { ...parts.footer.fallbackGrid, from: 4 };
    const counted = { ...parts, footer: { ...parts.footer, fallbackGrid } };
    const faces = () =>
      buttons.map((button) =>
        ["x", "y", "width", "height"].map((field) => value(button, `--ui-action-${field}`)),
      );
    buttons[3]!.hidden = true;
    expect(frame.layout(wide, parts).footer?.axis).toBe("row");
    const grid = frame.layout(wide, counted);
    expect(grid.footer).toBeUndefined();
    expect(grid.frame.footer?.height).toBe(104);
    expect(frame.footer.element.dataset.uiActionAxis).toBe("grid");
    expect(faces()).toEqual([
      ["0", "0", "298", "48"],
      ["314", "0", "298", "48"],
      ["0", "56", "298", "48"],
      ["", "", "", ""],
      ["415", "56", "95", "48"],
    ]);
    buttons[2]!.hidden = true;
    const row = frame.layout(wide, counted);
    expect(row.footer?.axis).toBe("row");
    expect(row.frame.footer?.height).toBe(48);
    expect(frame.footer.element.dataset.uiActionAxis).toBe("row");
  });

  it("centres the row under align centre and takes the grid where it does not fit", () => {
    const { buttons, frame, parts } = menu();
    const centred = {
      ...parts,
      footer: { ...parts.footer, context: { align: "centre" } },
    } as const;
    const fit = (width: number) =>
      frame.layout({ ...context, families: { medium: width + 32 } }, centred);
    const row = fit(612);
    expect(row.footer?.axis).toBe("row");
    // 605 wide in 612: 3 before and 4 after, moved half a unit onto the card's midpoint.
    expect(buttons.map((button) => Number(value(button, "--ui-action-x")))).toEqual([
      3.5, 160.5, 262.5, 374.5, 513.5,
    ]);
    const grid = fit(604);
    expect(grid.footer).toBeUndefined();
    expect(grid.frame.footer?.height).toBe(160);
    expect(frame.footer.element.dataset.uiActionAxis).toBe("grid");
  });

  it.each([0, -1, 1.5, Number.NaN])("refuses a footer grid from of %s", (from) => {
    const { frame, parts } = menu();
    const fallbackGrid = { ...parts.footer.fallbackGrid, from };
    const lay = () =>
      frame.layout(context, { ...parts, footer: { ...parts.footer, fallbackGrid } });
    expect(lay).toThrow(RangeError);
    expect(lay).toThrow(/from must be a positive integer/);
  });

  it("keeps the default stack and refuses an oversized fallback before grid placement", () => {
    const { frame, parts } = menu();
    const normal = { ...parts, footer: { actions: parts.footer.actions } };
    expect(frame.layout(CONTEXT, normal).footer?.axis).toBe("stack");
    expect(() => frame.layout(context, normal)).toThrow(/header and footer/);
    expect(() => frame.layout({ ...context, families: { medium: 242 + 32 } }, parts)).toThrow(
      /header and footer/,
    );
    expect(frame.footer.element.dataset.uiActionAxis).toBe("stack");
    expect(
      frame.layout({ ...context, families: { medium: 243 + 32 } }, parts).frame.footer?.height,
    ).toBe(160);
  });

  it("keeps an ordinary grid in the card press context across refits", () => {
    const { buttons, frame, parts, root } = menu();
    const neighbor = document.createElement("button");
    frame.content.append(neighbor);
    boxAt(root, 0, 0, 720, 360);
    boxAt(frame.footer.element, 126, 130, 468, 160);
    boxAt(neighbor, 126, 74, 226, 48);
    const presses = createPressContext(root);
    presses.add(frame.footer);
    presses.add(neighbor);
    frame.layout(context, parts);
    frame.layout(context, { ...parts, body: 48 });
    expect(value(buttons[0]!, "--ui-action-outset-top")).toBe("4");
    presses.dispose();
    expect(value(buttons[0]!, "--ui-action-outset-top")).toBe("12");
  });

  it("rejects mixing a grid fallback with explicit axes, edges or a middle slot", () => {
    const { frame, parts } = menu();
    const { actions } = parts.footer;
    const middle = { element: document.createElement("div"), size: { height: 48, width: 60 } };
    for (const options of [
      { context: { axis: "stack" } },
      { context: { axis: "row" } },
      { context: { align: "edges" } },
      { context: { middle } },
      { actions: [{ ...actions[0]!, edge: "end" }] },
    ] as const) {
      expect(() =>
        frame.layout(context, { ...parts, footer: { ...parts.footer, ...options } }),
      ).toThrow(/grid fallback/);
    }
  });

  it("projects grid edges from the footer origin and clamps press outsets across rows", () => {
    const { buttons, frame, parts, root } = menu();
    const presses = createPressContext(root);
    presses.add(frame.footer);
    const project = {
      x: (x: number) => Math.floor(x * 1.25),
      y: (y: number) => Math.floor(y * 1.5),
    };
    const { frame: placed, units } = frame.layout({ ...context, project }, parts);
    expect(placed.footer).toMatchObject({ height: 240, width: 585 });
    const origin = units.footer!;
    expect(value(buttons[4]!, "--ui-action-x")).toBe(
      String(project.x(origin.x + 186) - project.x(origin.x)),
    );
    expect(value(buttons[0]!, "--ui-action-outset-right")).toBe("10");
    expect(value(buttons[0]!, "--ui-action-outset-bottom")).toBe("6");
    expect(value(buttons[2]!, "--ui-action-outset-top")).toBe("6");
    presses.dispose();
  });
});

describe("createModalFrame", () => {
  it("keeps presses on the frame from the canvas engine's window listeners until disposed", () => {
    const { frame } = page();
    const bubbled = vi.fn();
    window.addEventListener("mousedown", bubbled);
    window.addEventListener("touchstart", bubbled);
    const press = (target: Element, type: string) =>
      target.dispatchEvent(new Event(type, { bubbles: true }));
    press(frame.backdrop, "mousedown");
    press(frame.content, "touchstart");
    expect(bubbled).not.toHaveBeenCalled();
    frame.dispose();
    press(frame.backdrop, "mousedown");
    expect(bubbled).toHaveBeenCalledOnce();
    window.removeEventListener("mousedown", bubbled);
    window.removeEventListener("touchstart", bubbled);
  });

  it("builds a named dialog with its skin under its parts", () => {
    const { frame } = page();
    expect(frame.card.getAttribute("role")).toBe("dialog");
    expect(frame.card.id).toBe("leave");
    expect(frame.card.getAttribute("aria-labelledby")).toBe("leave-title");
    expect(frame.title.id).toBe("leave-title");
    expect(frame.title.textContent).toBe("Leave");
    expect(frame.card.getAttribute("aria-describedby")).toBe("leave-text");
    expect(document.getElementById("leave-text")?.textContent).toBe("Leave the walk?");
    expect(frame.card.classList.contains("game-card")).toBe(true);
    expect(frame.skin.className).toBe(`${MODAL_SKIN_CLASS} ui-frame`);
    expect(frame.skin.getAttribute("aria-hidden")).toBe("true");
    expect([...frame.card.children].map((child) => child.classList[0])).toEqual([
      MODAL_SKIN_CLASS,
      MODAL_HEADER_CLASS,
      MODAL_BODY_CLASS,
      MODAL_FOOTER_CLASS,
    ]);
    expect([...frame.element.children]).toEqual([frame.backdrop, frame.card]);
    const title = frame.title;
    expect(title.tagName).toBe("H2");
    frame.setTitle("Leave now");
    expect(frame.header.firstElementChild).toBe(title);
    expect(title.textContent).toBe("Leave now");
    expect(title.children).toHaveLength(0);
    expect(frame.card.getAttribute("aria-labelledby")).toBe(title.id);
    expect(() => createModalFrame(document, { id: "1 bad", title: "x" })).toThrow(RangeError);
    expect(
      createModalFrame(document, {
        id: "ask",
        role: "alertdialog",
        title: "Ask",
      }).card.getAttribute("role"),
    ).toBe("alertdialog");
  });

  it("places every part from the measured title, content and footer", () => {
    const parts = page();
    const { close, frame, leave, stay } = parts;
    const { footer, frame: layout } = layOut(frame, parts);
    expect(layout.card).toEqual({ height: 232, width: 500, x: 230, y: 154 });
    expect(value(frame.card, "--ui-modal-card-x")).toBe("230");
    expect(value(frame.card, "--ui-modal-card-height")).toBe("232");
    expect(value(frame.card, "--ui-modal-title-x")).toBe("50");
    expect(value(frame.card, "--ui-modal-title-y")).toBe("16");
    expect(value(frame.card, "--ui-modal-title-width")).toBe("400");
    expect(value(frame.card, "--ui-modal-body-y")).toBe("60");
    expect(value(frame.card, "--ui-modal-body-height")).toBe("100");
    expect(value(frame.card, "--ui-modal-inset-bottom")).toBe("0");
    expect(value(frame.card, "--ui-modal-footer-x")).toBe("16");
    expect(value(frame.card, "--ui-modal-footer-y")).toBe("168");
    expect(frame.card.hasAttribute("data-ui-modal-footer")).toBe(true);
    expect(footer?.variant).toBe("footer");
    // Two actions centred in the 468 room as one group, 186 wide, the primary on the right.
    expect(value(stay, "--ui-action-x")).toBe("141");
    expect(value(leave, "--ui-action-x")).toBe(String(141 + 80 + 16));
    // The close control is the card's last child, its box the face and its press area outset.
    expect(frame.card.lastElementChild).toBe(close);
    expect(close.classList.contains(MODAL_CLOSE_CLASS)).toBe(true);
    expect(value(close, "--ui-modal-close-x")).toBe("470");
    expect(value(close, "--ui-modal-close-y")).toBe("6");
    expect(value(close, "--ui-modal-close-outset-right")).toBe("12");
  });

  it("centres a natural-width row on an odd-width card and keeps its focus and hit geometry", () => {
    const { frame, leave, stay } = page();
    frame.footer.element.prepend(leave);
    const stayAction = {
      element: stay,
      role: "secondary",
      size: { height: 48, width: 76 },
    } as const;
    const leaveAction = {
      element: leave,
      role: "primary",
      size: { height: 48, width: 80 },
    } as const;
    const sizes = { body: 100, title: { height: 28 } };
    const { footer, frame: layout } = frame.layout(ODD_FOOTER, {
      ...sizes,
      footer: { actions: [leaveAction, stayAction] },
    });
    expect(footer?.actions).toMatchObject([
      { face: { width: 80, x: 238.5 }, order: 1 },
      { face: { width: 76, x: 146.5 }, order: 0 },
    ]);
    const left = Number(value(stay, "--ui-action-x"));
    const right = Number(value(leave, "--ui-action-x")) + 80;
    expect(layout.footer!.x + (left + right) / 2).toBe(layout.card.x + layout.card.width / 2);
    expect([...frame.footer.element.children]).toEqual([stay, leave]);
    stay.focus();
    leave.hidden = true;
    const single = {
      ...sizes,
      footer: { actions: [leaveAction, stayAction], context: { press: { margin: 12 } } },
    };
    const { footer: solo } = frame.layout(ODD_FOOTER, single);
    expect(solo?.actions[1]).toMatchObject({ face: { x: 194.5 }, press: { x: 182.5 } });
    expect(document.activeElement).toBe(stay);
    frame.layout({ ...ODD_FOOTER, families: PLAIN.families }, single);
    expect(value(stay, "--ui-action-x")).toBe("194");
  });

  it("uses the fractional face in the shared press context", () => {
    const { frame, root, stay } = page();
    const neighbor = document.createElement("button");
    root.append(neighbor);
    boxAt(root, 0, 0, 960, 540);
    boxAt(frame.footer.element, 40, 100, 465, 48);
    boxAt(neighbor, 215, 100, 10, 48);
    const presses = createPressContext(root);
    presses.add(frame.footer);
    presses.add(neighbor);
    frame.layout(ODD_FOOTER, {
      body: 100,
      footer: {
        actions: [{ element: stay, role: "primary", size: { height: 48, width: 76 } }],
        context: { press: { margin: 12 } },
      },
      title: { height: 28 },
    });
    expect(value(stay, "--ui-action-outset-left")).toBe("5.5");
    presses.apply();
    expect(value(stay, "--ui-action-outset-left")).toBe("5.5");
    presses.dispose();
    expect(value(stay, "--ui-action-outset-left")).toBe("12");
  });

  it("keeps whole-unit stack, pinned, middle-slot and projected footer placement", () => {
    const { frame, stay } = page();
    const action = { element: stay, role: "primary", size: { height: 48, width: 76 } } as const;
    const sizes = { body: 100, title: { height: 28 } };
    const middle = document.createElement("div");
    frame.footer.element.append(middle);
    const x = () => value(stay, "--ui-action-x");
    frame.layout(ODD_FOOTER, {
      ...sizes,
      footer: { actions: [action], context: { axis: "stack" } },
    });
    expect(x()).toBe("194");
    frame.layout(ODD_FOOTER, { ...sizes, footer: { actions: [{ ...action, edge: "end" }] } });
    expect(x()).toBe("389");
    frame.layout(ODD_FOOTER, {
      ...sizes,
      footer: {
        actions: [action],
        context: { middle: { element: middle, size: { height: 48, width: 50 } } },
      },
    });
    expect(x()).toBe("389");
    expect(value(middle, "--ui-action-x")).toBe("207");
    frame.layout(
      { ...ODD_FOOTER, project: { x: (edge) => edge * 2, y: (edge) => edge * 2 } },
      { ...sizes, footer: { actions: [action] } },
    );
    expect(x()).toBe("388");
  });

  it("lays out a footer whose hidden action has no size", () => {
    const { close, frame, leave, stay } = page();
    height(frame.title, 28);
    height(frame.content, 100);
    leave.hidden = true;
    const { footer } = frame.layout(CONTEXT, {
      close,
      footer: {
        actions: [
          { element: stay, role: "secondary", size: { height: 48, width: 80 } },
          { edge: "end", element: leave, role: "primary" },
        ],
      },
    });
    expect(footer!.actions.map(({ hidden }) => hidden)).toEqual([false, true]);
    expect(value(stay, "--ui-action-width")).toBe("80");
  });

  it("lays out a footer whose hidden action measures empty, as in a browser", () => {
    const { close, frame, leave, stay } = page();
    height(frame.title, 28);
    height(frame.content, 100);
    layoutBox(stay, { height: 48, width: 80 });
    leave.hidden = true;
    const sizes = frame.footer.measure([stay, leave]);
    expect(sizes).toEqual([
      { height: 48, width: 80 },
      { height: 0, width: 0 },
    ]);
    const actions = [
      { element: stay, role: "secondary", size: sizes[0]! },
      { edge: "end", element: leave, role: "primary", size: sizes[1]! },
    ] as const;
    const { footer } = frame.layout(CONTEXT, { close, footer: { actions } });
    expect(footer!.actions.map(({ hidden }) => hidden)).toEqual([false, true]);
    expect(value(stay, "--ui-action-width")).toBe("80");
    // A shown action that measures empty still refuses.
    leave.hidden = false;
    expect(() => frame.layout(CONTEXT, { close, footer: { actions } })).toThrow(RangeError);
  });

  it("passes the footer's align through, so edges pins two actions at the room's edges", () => {
    const { close, frame, leave, stay } = page();
    height(frame.title, 28);
    height(frame.content, 100);
    const actions = [
      { element: stay, role: "secondary", size: { height: 48, width: 80 } },
      { element: leave, role: "primary", size: { height: 48, width: 90 } },
    ] as const;
    const { footer } = frame.layout(CONTEXT, {
      close,
      footer: { actions, context: { align: "edges" } },
    });
    expect(value(stay, "--ui-action-x")).toBe("0");
    expect(value(leave, "--ui-action-x")).toBe(String(468 - 90));
    expect(footer?.actions[1]).toMatchObject({ face: { x: 378 }, outset: { left: 12 } });
    frame.layout(CONTEXT, { close, footer: { actions, context: { align: "auto" } } });
    expect(value(stay, "--ui-action-x")).toBe("141");
    expect(value(leave, "--ui-action-x")).toBe("237");
    expect(() =>
      frame.layout(CONTEXT, {
        close,
        footer: { actions, context: { align: "middle" as "auto" } },
      }),
    ).toThrow(RangeError);
  });

  it("centres three actions under align centre on the card midpoint, pinned under auto", () => {
    const { frame, leave, stay } = page();
    const help = document.createElement("button");
    frame.footer.element.prepend(leave, help);
    const actions = [
      { element: leave, role: "primary", size: { height: 48, width: 80 } },
      { element: stay, role: "secondary", size: { height: 48, width: 76 } },
      { element: help, role: "navigation", size: { height: 48, width: 60 } },
    ] as const;
    const sizes = { body: 100, title: { height: 28 } };
    const xs = () => [stay, help, leave].map((button) => Number(value(button, "--ui-action-x")));
    const { footer, frame: layout } = frame.layout(ODD_FOOTER, {
      ...sizes,
      footer: { actions, context: { align: "centre" } },
    });
    expect(footer?.axis).toBe("row");
    // 248 wide in the 465 room, moved half a unit onto the card's midpoint.
    expect(xs()).toEqual([108.5, 200.5, 276.5]);
    expect(layout.footer!.x + (108.5 + 276.5 + 80) / 2).toBe(layout.card.x + layout.card.width / 2);
    expect([...frame.footer.element.children]).toEqual([stay, help, leave]);
    frame.layout(ODD_FOOTER, { ...sizes, footer: { actions } });
    expect(xs()).toEqual([0, 92, 385]);
  });

  it("passes footer edges through, pinning Previous left and Next right in Tab order", () => {
    const { close, frame, leave: next, root, stay: previous } = page();
    // The game appends Next first; the footer puts Previous first in screen and focus order.
    frame.footer.element.prepend(next);
    height(frame.title, 28);
    height(frame.content, 100);
    const actions = [
      { edge: "end", element: next, role: "secondary", size: { height: 48, width: 90 } },
      { edge: "start", element: previous, role: "secondary", size: { height: 48, width: 80 } },
    ] as const;
    const { footer } = frame.layout(CONTEXT, { close, footer: { actions } });
    expect(value(previous, "--ui-action-x")).toBe("0");
    expect(value(next, "--ui-action-x")).toBe(String(468 - 90));
    expect(footer?.actions[0]).toMatchObject({ face: { x: 378 }, order: 1 });
    expect([...frame.card.querySelectorAll("button")]).toEqual([previous, next, close]);
    // A sole action keeps its edge rather than centring.
    previous.hidden = true;
    frame.layout(CONTEXT, { close, footer: { actions } });
    expect(value(next, "--ui-action-x")).toBe("378");
    previous.hidden = false;
    frame.layout(CONTEXT, { close, footer: { actions } });
    const layer = createModalLayer(root);
    frame.open({ close: vi.fn(), focus: previous, layer });
    const order = [1, 2, 3].map(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Tab" }),
      );
      return document.activeElement;
    });
    expect(order).toEqual([next, close, previous]);
    layer.dispose();
  });

  it("measures the content without the bottom inset it holds when there is no footer", () => {
    const { frame } = page();
    height(frame.title, 20);
    height(frame.content, 46);
    const { frame: layout } = frame.layout(PLAIN);
    expect(value(frame.card, "--ui-modal-inset-bottom")).toBe("16");
    expect(layout.body.height).toBe(46);
    expect(frame.card.hasAttribute("data-ui-modal-footer")).toBe(false);
  });

  it("refuses a close control without geometry, and geometry without one, before any change", () => {
    const parts = page();
    expect(() => parts.frame.layout(CONTEXT)).toThrow(RangeError);
    expect(() => parts.frame.layout(PLAIN, { close: parts.close })).toThrow(RangeError);
    expect(() =>
      parts.frame.layout(
        { ...CONTEXT, content: { height: 100, width: 960, x: 0, y: 0 } },
        { close: parts.close, title: { inset: 40 } },
      ),
    ).toThrow(RangeError);
    expect(parts.frame.card.getAttribute("style")).toBeNull();
    expect(parts.close.parentElement).toBeNull();
  });

  it("releases a replaced close control", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const other = document.createElement("button");
    parts.frame.layout(CONTEXT, { close: other });
    expect(parts.close.parentElement).toBeNull();
    expect(parts.close.classList.contains(MODAL_CLOSE_CLASS)).toBe(false);
    expect(value(parts.close, "--ui-modal-close-x")).toBe("");
    expect(parts.frame.card.lastElementChild).toBe(other);
  });

  it("opens on the modal layer in dialog isolation and returns the focus to the opener", () => {
    const parts = page();
    const { frame, hud, opener, root, stay } = parts;
    layOut(frame, parts);
    const layer = createModalLayer(root);
    const gate = createModalInputGate();
    opener.focus();
    const dismiss = vi.fn();
    const session = frame.open({ close: dismiss, focus: stay, input: gate, layer });
    expect(frame.card.getAttribute("aria-modal")).toBe("true");
    expect(hud.hasAttribute("inert")).toBe(true);
    expect(frame.backdrop.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(stay);
    expect(session.scope?.accepts()).toBe(true);
    expect(gate.accepts()).toBe(false);
    expect(() => frame.open({ layer })).toThrow(Error);
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
    stay.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
    expect(dismiss).toHaveBeenCalledTimes(1);
    session.close();
    session.close();
    expect(frame.card.hasAttribute("aria-modal")).toBe(false);
    expect(hud.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(opener);
    expect(gate.accepts()).toBe(true);
    layer.dispose();
  });

  it("dismisses on a backdrop tap only with a close and an input gate", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    expect(() => parts.frame.open({ layer, outsideTap: { tapMaxDistance: 8 } })).toThrow(
      RangeError,
    );
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    const dismiss = vi.fn();
    const session = parts.frame.open({
      close: dismiss,
      input: createModalInputGate(),
      layer,
      outsideTap: { tapMaxDistance: 8 },
    });
    const press = (type: string) =>
      parts.frame.backdrop.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          clientX: 1,
          clientY: 1,
          isPrimary: true,
          pointerId: 1,
        }),
      );
    press("pointerdown");
    press("pointerup");
    expect(dismiss).toHaveBeenCalledTimes(1);
    session.close();
    press("pointerdown");
    press("pointerup");
    expect(dismiss).toHaveBeenCalledTimes(1);
    layer.dispose();
  });

  it("keeps companion controls live beside the card, after its controls in the focus order", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const companion = document.createElement("button");
    parts.frame.element.append(companion);
    const pressed = vi.fn();
    const covered = vi.fn();
    companion.addEventListener("click", pressed);
    parts.opener.addEventListener("click", covered);
    const layer = createModalLayer(parts.root);
    const dismiss = vi.fn();
    const session = parts.frame.open({
      close: dismiss,
      focus: parts.leave,
      input: createModalInputGate(),
      layer,
      live: [companion],
      outsideTap: { tapMaxDistance: 8 },
    });
    expect(companion.closest("[inert]")).toBeNull();
    expect(parts.hud.inert).toBe(true);
    companion.click();
    parts.opener.click();
    expect(pressed).toHaveBeenCalledOnce();
    expect(covered).not.toHaveBeenCalled();
    parts.close.focus();
    const tab = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Tab" });
    parts.close.dispatchEvent(tab);
    expect(document.activeElement).toBe(companion);
    expect(dismiss).not.toHaveBeenCalled();
    session.close();
    expect(parts.hud.inert).toBe(false);
    layer.dispose();
  });

  it("refuses live elements on a page and ones inside the card", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    expect(() => parts.frame.open({ layer, live: [parts.stay] })).toThrow(RangeError);
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    parts.frame.layout(
      { content: { height: 500, width: 960, x: 0, y: 40 }, variant: "page" },
      { scroll: "game" },
    );
    expect(() => parts.frame.open({ live: [parts.opener] })).toThrow(RangeError);
    layer.dispose();
  });

  it("puts a body taller than its room with no control in the Tab order while it scrolls", () => {
    const parts = page();
    const { body } = parts.frame;
    Object.defineProperty(body, "clientHeight", { configurable: true, value: 300 });
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 900 });
    height(parts.frame.title, 28);
    height(parts.frame.content, 900);
    const footer = {
      actions: [
        { element: parts.stay, role: "secondary", size: { height: 48, width: 80 } },
        { element: parts.leave, role: "primary", size: { height: 48, width: 90 } },
      ],
    } as const;
    const { frame } = parts.frame.layout(CONTEXT, { close: parts.close, footer });
    expect(frame.scrolls).toBe(true);
    expect(body.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(body.tabIndex).toBe(0);
    // A body the game scrolls is the game's to put in the Tab order.
    parts.frame.layout(CONTEXT, { close: parts.close, footer, scroll: "game" });
    expect(body.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(body.hasAttribute("tabindex")).toBe(false);
    // A body whose content fits its room is no tab stop.
    Object.defineProperty(body, "scrollHeight", { configurable: true, value: 100 });
    height(parts.frame.content, 100);
    parts.frame.layout(CONTEXT, { close: parts.close, footer });
    expect(body.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(body.hasAttribute("tabindex")).toBe(false);
  });

  it("closes its session and releases its marks on dispose", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    parts.frame.open({ layer });
    parts.frame.dispose();
    parts.frame.dispose();
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    expect(parts.close.classList.contains(MODAL_CLOSE_CLASS)).toBe(false);
    expect(parts.stay.classList.contains("ui-action")).toBe(false);
    expect(() => parts.frame.layout(CONTEXT, { close: parts.close })).toThrow(Error);
    layer.dispose();
  });
});

describe("createModalFrame for pages, projection and Chibi's cards", () => {
  it("names a frame without a title by its label", () => {
    const frame = createModalFrame(document, { id: "pick", label: "Pick a stage" });
    document.body.append(frame.element);
    expect(frame.card.getAttribute("aria-label")).toBe("Pick a stage");
    expect(frame.card.hasAttribute("aria-labelledby")).toBe(false);
    expect(frame.title.hidden).toBe(true);
    expect(frame.title.id).toBe("");
    expect(() => frame.setTitle("Pick")).toThrow(Error);
    height(frame.content, 40);
    const { frame: layout } = frame.layout(PLAIN);
    // The header is the padding; the content's measured height holds the bottom inset.
    expect(layout.header.height).toBe(16);
    expect(layout.body.height).toBe(40);
    expect(() => frame.layout(PLAIN, { title: { inset: 4 } })).toThrow(RangeError);
    expect(() => createModalFrame(document, { id: "a" })).toThrow(RangeError);
    expect(() => createModalFrame(document, { id: "a", label: "A", title: "A" })).toThrow(
      RangeError,
    );
    expect(() => createModalFrame(document, { id: "a", label: " " })).toThrow(RangeError);
  });

  it("shows the footer while its group measures, before the first layout", () => {
    const { frame, stay } = page();
    stay.style.cssText = "box-sizing: border-box; width: 80px; height: 48px";
    let measuring: boolean | undefined;
    vi.spyOn(stay, "getBoundingClientRect").mockImplementation(() => {
      measuring = frame.card.hasAttribute("data-ui-modal-measuring");
      return { height: 48, width: 80 } as DOMRect;
    });
    expect(frame.footer.measure([stay])).toEqual([{ height: 48, width: 80 }]);
    expect(measuring).toBe(true);
    expect(frame.card.hasAttribute("data-ui-modal-measuring")).toBe(false);
    expect(frame.footerSlot.firstElementChild).toBe(frame.footer.element);
  });

  it("places a backdrop past the content rect, and leaves a card's parts as they were", () => {
    const parts = page();
    const { close, frame } = parts;
    layOut(frame, parts);
    // A card without the new options carries none of their marks.
    expect(frame.backdrop.getAttribute("style")).toBeNull();
    expect(frame.element.hasAttribute("data-ui-modal-projected")).toBe(false);
    expect(frame.card.hasAttribute("data-ui-modal-scroll")).toBe(false);
    expect(frame.card.getAttribute("style")).not.toMatch(/inset-(left|right)|title-height/);
    expect(value(frame.card, "--ui-modal-inset-side")).toBe("16");
    frame.layout({ ...CONTEXT, backdrop: { height: 600, width: 1100, x: -70, y: -30 } }, { close });
    expect(frame.backdrop.hasAttribute("data-ui-modal-placed")).toBe(true);
    expect(value(frame.backdrop, "--ui-modal-backdrop-x")).toBe("-70");
    expect(value(frame.backdrop, "--ui-modal-backdrop-height")).toBe("600");
    frame.layout(CONTEXT, { close });
    expect(frame.backdrop.hasAttribute("data-ui-modal-placed")).toBe(false);
    expect(value(frame.backdrop, "--ui-modal-backdrop-x")).toBe("");
  });

  it("opens a page without the modal layer, leaving covered chrome live", () => {
    const parts = page();
    const { close, frame, hud, opener, root, stay } = parts;
    const bar = document.createElement("button");
    hud.append(bar);
    height(frame.title, 28);
    height(frame.content, 100);
    const footer = {
      actions: [{ element: stay, role: "primary", size: { height: 48, width: 80 } }],
    } as const;
    frame.layout(
      { content: { height: 500, width: 960, x: 0, y: 40 }, variant: "page" },
      {
        footer,
        scroll: "game",
      },
    );
    expect(frame.backdrop.hidden).toBe(true);
    expect(frame.card.getAttribute("data-ui-modal-variant")).toBe("page");
    expect(frame.card.getAttribute("data-ui-modal-scroll")).toBe("game");
    const layer = createModalLayer(root);
    expect(() => frame.open({ layer })).toThrow("A page is not modal");
    expect(() => frame.open({ close: vi.fn() })).toThrow(RangeError);
    expect(() => frame.open({ pinned: true })).toThrow(RangeError);
    opener.focus();
    const gate = createModalInputGate();
    const session = frame.open({ focus: stay, input: gate });
    expect(frame.card.hasAttribute("aria-modal")).toBe(false);
    expect(hud.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(stay);
    expect(gate.accepts()).toBe(false);
    expect(() => frame.layout(CONTEXT, { close })).toThrow(RangeError);
    session.close();
    session.close();
    expect(document.activeElement).toBe(opener);
    expect(gate.accepts()).toBe(true);
    // Live chrome the player moved the focus to keeps it.
    const again = frame.open({ focus: stay });
    bar.focus();
    again.close();
    expect(document.activeElement).toBe(bar);
    // Laid out as a card, it has its backdrop again and opens on the layer.
    frame.layout(CONTEXT, { close });
    expect(frame.backdrop.hidden).toBe(false);
    frame.open({ layer }).close();
    layer.dispose();
  });

  it("places a projected page on the game's grid with the game's title and footer", () => {
    const frame = createModalFrame(document, { id: "shop", title: "Pet shop" });
    document.body.append(frame.element);
    const project = { x: (edge: number) => 3 * edge, y: (edge: number) => 3 * edge + 1 };
    const pageContext = {
      content: { height: 520, width: 360, x: 0, y: 40 },
      insets: { bottom: 12, side: 8 },
      variant: "page",
    } as const;
    const sizes = { body: 600, footer: { height: 48 }, title: { height: 15, inset: 24 } };
    const { frame: layout, units } = frame.layout(
      { ...pageContext, project },
      { ...sizes, scroll: "game" },
    );
    // units are the game's own rects, for placing its title ink and Back.
    expect(units.title).toEqual({ height: 15, width: 328, x: 16, y: 64 });
    expect(units.footer).toEqual({ height: 48, width: 344, x: 8, y: 500 });
    expect(layout.card).toEqual({ height: 1560, width: 1080, x: 0, y: 121 });
    expect(frame.element.hasAttribute("data-ui-modal-projected")).toBe(true);
    expect(value(frame.card, "--ui-modal-card-y")).toBe("121");
    expect(value(frame.card, "--ui-modal-title-x")).toBe("48");
    expect(value(frame.card, "--ui-modal-title-y")).toBe("72");
    expect(value(frame.card, "--ui-modal-title-height")).toBe("45");
    expect(value(frame.card, "--ui-modal-footer-y")).toBe(String(1501 - 121));
    expect(value(frame.card, "--ui-modal-inset-left")).toBe("24");
    expect(value(frame.card, "--ui-modal-inset-right")).toBe("24");
    expect(value(frame.card, "--ui-modal-inset-bottom")).toBe("0");
    expect(value(frame.card, "--ui-modal-inset-side")).toBe("");
    expect(frame.card.hasAttribute("data-ui-modal-footer")).toBe(true);
    const projected = { ...pageContext, project };
    expect(() => frame.layout(projected, { ...sizes, title: { inset: 24 } })).toThrow(RangeError);
    expect(() => frame.layout(projected, { title: sizes.title })).toThrow(RangeError);
    // The kit footer takes the frame's projection.
    expect(frame.layout(projected, { ...sizes, footer: { actions: [] } }).footer).toBeDefined();
    expect(frame.footer.element.hasAttribute("data-ui-action-projected")).toBe(true);
    // Unprojected, the measured title takes no height and the sides share one inset.
    height(frame.title, 15);
    height(frame.content, 0);
    frame.layout(pageContext, { footer: sizes.footer, title: { inset: 24 } });
    expect(frame.element.hasAttribute("data-ui-modal-projected")).toBe(false);
    expect(value(frame.card, "--ui-modal-inset-left")).toBe("");
    expect(value(frame.card, "--ui-modal-inset-side")).toBe("8");
    expect(value(frame.card, "--ui-modal-title-height")).toBe("");
  });
});

describe("createModalFrame sessions", () => {
  const paintAtOnce = () =>
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((paint) => {
      paint(0);
      return 1;
    });
  const reveal = () => {
    let settle!: (revealed: boolean) => void;
    const revealed = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    return { cancel: vi.fn(), revealed, settle };
  };

  it("takes input and the modal layer only once its art is revealed and painted", async () => {
    paintAtOnce();
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    const art = reveal();
    const onPaint = vi.fn();
    const session = parts.frame.open({
      focus: parts.leave,
      input: gate,
      layer,
      onPaint,
      reveal: art,
    });
    expect(gate.accepts()).toBe(false);
    expect(session.accepts()).toBe(false);
    expect(parts.frame.card.inert).toBe(true);
    expect(parts.frame.card.getAttribute("aria-hidden")).toBe("true");
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    art.settle(true);
    await vi.waitFor(() => expect(onPaint).toHaveBeenCalledOnce());
    expect(session.accepts()).toBe(true);
    expect(parts.frame.card.inert).toBe(false);
    expect(parts.frame.card.hasAttribute("aria-hidden")).toBe(false);
    expect(parts.frame.card.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(parts.leave);
    session.close();
    expect(art.cancel).toHaveBeenCalledOnce();
    expect(gate.accepts()).toBe(true);
    layer.dispose();
  });

  it("opens its input scope after the card is on the layer and holds the focus", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    parts.opener.focus();
    const seen: (Element | null)[] = [];
    let listening = false;
    gate.subscribe(() => {
      if (listening) {
        seen.push(document.activeElement);
      }
    });
    listening = true;
    const session = parts.frame.open({ focus: parts.leave, input: gate, layer });
    expect(seen).toEqual([parts.leave]);
    session.setShown(false);
    seen.length = 0;
    session.setShown(true);
    expect(seen).toEqual([parts.leave]);
    session.close();
    layer.dispose();
  });

  it("opens the scope of a frame over another with the focus already in the upper card", () => {
    const lower = page();
    layOut(lower.frame, lower);
    const layer = createModalLayer(lower.root);
    const gate = createModalInputGate();
    const below = lower.frame.open({ focus: lower.stay, input: gate, layer });
    const upper = createModalFrame(document, { id: "upper", title: "Sure?" });
    const yes = document.createElement("button");
    upper.content.append(yes);
    lower.cards.append(upper.element);
    height(upper.title, 28);
    height(upper.content, 40);
    upper.layout(PLAIN);
    const seen: (Element | null)[] = [];
    let listening = false;
    gate.subscribe(() => {
      if (listening) {
        seen.push(document.activeElement);
      }
    });
    listening = true;
    const above = upper.open({ focus: yes, input: gate, layer });
    expect(seen).toEqual([yes]);
    expect(lower.frame.card.inert).toBe(true);
    above.close();
    expect(document.activeElement).toBe(lower.stay);
    below.close();
    layer.dispose();
  });

  it("notifies at open while a reveal is pending, then focuses the card before onPaint", async () => {
    paintAtOnce();
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    parts.opener.focus();
    const seen: (Element | null)[] = [];
    let listening = false;
    gate.subscribe(() => {
      if (listening) {
        seen.push(document.activeElement);
      }
    });
    listening = true;
    const art = reveal();
    let painted: Element | null = null;
    const session = parts.frame.open({
      focus: parts.leave,
      input: gate,
      layer,
      onPaint: () => {
        painted = document.activeElement;
      },
      reveal: art,
    });
    expect(seen).toEqual([parts.opener]);
    expect(parts.frame.card.inert).toBe(true);
    art.settle(true);
    await vi.waitFor(() => expect(painted).toBe(parts.leave));
    session.close();
    layer.dispose();
  });

  it("never takes input after a reveal settles unrevealed", async () => {
    paintAtOnce();
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const art = reveal();
    const session = parts.frame.open({ layer, reveal: art });
    art.settle(false);
    await art.revealed;
    await Promise.resolve();
    expect(session.accepts()).toBe(false);
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    session.close();
    layer.dispose();
  });

  it("leaves the layer while hidden, inert or disabled and goes back on after", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    const session = parts.frame.open({ focus: parts.leave, input: gate, layer });
    const onLayer = () => parts.frame.card.hasAttribute("aria-modal");
    expect(onLayer()).toBe(true);
    const check = session.capture();
    session.setShown(false);
    expect(check()).toBe(false);
    expect(parts.frame.element.hidden).toBe(true);
    expect(onLayer()).toBe(false);
    expect(parts.hud.inert).toBe(false);
    expect(session.scope).toBeUndefined();
    expect(gate.accepts()).toBe(true);
    session.setShown(true);
    expect(parts.frame.element.hidden).toBe(false);
    expect(onLayer()).toBe(true);
    expect(gate.accepts()).toBe(false);
    session.setInert(true);
    expect(parts.frame.element.hidden).toBe(false);
    expect(parts.frame.card.inert).toBe(true);
    expect(onLayer()).toBe(false);
    expect(gate.accepts()).toBe(true);
    session.setInert(false);
    expect(onLayer()).toBe(true);
    session.setEnabled(false);
    expect(parts.frame.card.inert).toBe(true);
    expect(onLayer()).toBe(false);
    expect(session.scope?.accepts()).toBe(true);
    expect(gate.accepts()).toBe(false);
    expect(session.accepts()).toBe(false);
    session.setEnabled(true);
    expect(onLayer()).toBe(true);
    expect(session.accepts()).toBe(true);
    session.close();
    expect(parts.frame.card.inert).toBe(false);
    expect(gate.accepts()).toBe(true);
    layer.dispose();
  });

  it("returns the focus to a frame below when the frame over it closes", () => {
    const lower = page();
    layOut(lower.frame, lower);
    const layer = createModalLayer(lower.root);
    const gate = createModalInputGate();
    const below = lower.frame.open({ focus: lower.stay, input: gate, layer });
    const upper = createModalFrame(document, { id: "upper", title: "Sure?" });
    const yes = document.createElement("button");
    upper.content.append(yes);
    lower.cards.append(upper.element);
    height(upper.title, 28);
    height(upper.content, 40);
    upper.layout(PLAIN);
    const above = upper.open({ focus: yes, input: gate, layer });
    expect(below.accepts()).toBe(false);
    expect(lower.frame.card.inert).toBe(true);
    above.close();
    expect(below.accepts()).toBe(true);
    expect(lower.frame.card.inert).toBe(false);
    expect(document.activeElement).toBe(lower.stay);
    below.close();
    layer.dispose();
  });

  it("keeps a pinned frame on top of its layer and gate, opening a later frame beneath it", () => {
    const lower = page();
    layOut(lower.frame, lower);
    const layer = createModalLayer(lower.root);
    const gate = createModalInputGate();
    const pinned = lower.frame.open({ focus: lower.stay, input: gate, layer, pinned: true });
    const upper = createModalFrame(document, { id: "upper", title: "Sure?" });
    const yes = document.createElement("button");
    upper.content.append(yes);
    lower.cards.append(upper.element);
    height(upper.title, 28);
    height(upper.content, 40);
    upper.layout(PLAIN);
    const beneath = upper.open({ focus: yes, input: gate, layer });
    expect(layer.dialogs()).toEqual([upper.card, lower.frame.card]);
    expect([pinned.accepts(), beneath.accepts()]).toEqual([true, false]);
    expect([lower.frame.card.inert, upper.card.inert]).toEqual([false, true]);
    expect(document.activeElement).toBe(lower.stay);
    pinned.close();
    expect(beneath.accepts()).toBe(true);
    expect(upper.card.inert).toBe(false);
    expect(document.activeElement).toBe(yes);
    beneath.close();
    expect(layer.isOpen()).toBe(false);
    layer.dispose();
  });

  it("opens a card without a layer off the modal layer, its backdrop hidden for the session", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    expect(() => parts.frame.open({ close: vi.fn() })).toThrow(RangeError);
    expect(() => parts.frame.open({ pinned: false })).toThrow(RangeError);
    parts.opener.focus();
    const session = parts.frame.open({ focus: parts.stay });
    expect(parts.frame.backdrop.hidden).toBe(true);
    expect(parts.frame.card.hasAttribute("aria-modal")).toBe(false);
    expect(parts.hud.inert).toBe(false);
    expect(document.activeElement).toBe(parts.stay);
    session.close();
    expect(parts.frame.backdrop.hidden).toBe(false);
    expect(document.activeElement).toBe(parts.opener);
    parts.frame.layout(
      { content: { height: 500, width: 960, x: 0, y: 40 }, variant: "page" },
      { scroll: "game" },
    );
    expect(() => parts.frame.open({ layer })).toThrow("A page is not modal");
    layer.dispose();
  });

  it("guards clicks on the card and live elements with the session as the gate", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const companion = document.createElement("button");
    parts.frame.element.append(companion);
    const layer = createModalLayer(parts.root);
    const session = parts.frame.open({ clickGuard: {}, layer, live: [companion] });
    const clicked = vi.fn();
    parts.leave.addEventListener("click", clicked);
    companion.addEventListener("click", clicked);
    const click = (target: HTMLElement) =>
      target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    click(parts.leave);
    click(companion);
    expect(clicked).toHaveBeenCalledTimes(2);
    session.setEnabled(false);
    click(parts.leave);
    click(companion);
    expect(clicked).toHaveBeenCalledTimes(2);
    session.close();
    layer.dispose();
  });

  it("leaves no click guard behind when the layer refuses the card at open", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    const options = { clickGuard: {}, input: gate, layer };
    // Outside the layer's root, the layer refuses the card.
    parts.frame.element.remove();
    expect(() => parts.frame.open(options)).toThrow(RangeError);
    expect(gate.accepts()).toBe(true);
    parts.cards.append(parts.frame.element);
    const session = parts.frame.open(options);
    const clicked = vi.fn();
    parts.leave.addEventListener("click", clicked);
    parts.leave.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(clicked).toHaveBeenCalledTimes(1);
    session.close();
    layer.dispose();
  });

  it("keeps live elements inert while the session takes no input and returns them on close", () => {
    const parts = page();
    layOut(parts.frame, parts);
    const companion = document.createElement("button");
    parts.frame.element.append(companion);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    const session = parts.frame.open({ input: gate, layer, live: [companion] });
    expect(companion.inert).toBe(false);
    for (const [off, on] of [
      [() => session.setEnabled(false), () => session.setEnabled(true)],
      [() => session.setInert(true), () => session.setInert(false)],
      [() => session.setShown(false), () => session.setShown(true)],
    ] as const) {
      companion.focus();
      off();
      expect(companion.inert).toBe(true);
      expect(document.activeElement).not.toBe(companion);
      on();
      expect(companion.inert).toBe(false);
    }
    const other = gate.open();
    expect(companion.inert).toBe(true);
    session.close();
    expect(companion.inert).toBe(false);
    other.close();
    layer.dispose();
  });

  it("ends a press and hold on the card and live elements at each state and gate change", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const parts = page();
    const root = createActionRoot(
      {
        current: () => true,
        guard: { gate: { accepts: () => true, capture: () => () => true } },
        holdMs: 500,
        slopPx: () => 5,
      },
      parts.root,
    );
    const activate = vi.fn();
    const keep = root.button({
      content: { kind: "text", label: "Keep" },
      getAction: () => ({ activate }),
    });
    const companion = root.button({
      content: { kind: "text", label: "Map" },
      getAction: () => ({ activate }),
    });
    parts.frame.content.append(keep.element);
    parts.frame.element.append(companion.element);
    layOut(parts.frame, parts);
    const layer = createModalLayer(parts.root);
    const gate = createModalInputGate();
    const session = parts.frame.open({ input: gate, layer, live: [companion.element] });
    const pointer = (type: string, target: HTMLElement) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          button: 0,
          cancelable: true,
          isPrimary: true,
          pointerId: 3,
          pointerType: "touch",
        }),
      );
    let other: { close(): void } | undefined;
    const changes = [
      [() => session.setEnabled(false), () => session.setEnabled(true)],
      [() => session.setInert(true), () => session.setInert(false)],
      [() => session.setShown(false), () => session.setShown(true)],
      [() => (other = gate.open()), () => other?.close()],
    ] as const;
    for (const control of [keep.element, companion.element]) {
      for (const [change, restore] of changes) {
        pointer("pointerdown", control);
        expect(control.hasAttribute("data-ui-pressed")).toBe(true);
        change();
        expect(control.hasAttribute("data-ui-pressed")).toBe(false);
        vi.advanceTimersByTime(500);
        pointer("pointerup", control);
        restore();
      }
    }
    expect(activate).not.toHaveBeenCalled();
    // Closing ends a press too.
    pointer("pointerdown", keep.element);
    session.close();
    expect(keep.element.hasAttribute("data-ui-pressed")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(activate).not.toHaveBeenCalled();
    root.dispose();
    layer.dispose();
    vi.useRealTimers();
  });

  it("covers the viewport with its backdrop when asked", () => {
    const frame = createModalFrame(document, {
      backdropCover: "viewport",
      id: "cover",
      label: "Cover",
    });
    expect(frame.backdrop.getAttribute(MODAL_BACKDROP_COVER_ATTRIBUTE)).toBe("viewport");
    expect(() =>
      createModalFrame(document, { backdropCover: "screen" as never, id: "bad", label: "Bad" }),
    ).toThrow(RangeError);
  });
});

describe("modalFrame.css", () => {
  const css = readFileSync(join(import.meta.dirname, "modalFrame.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

  it.each([
    "--ui-modal-card-x",
    "--ui-modal-card-height",
    "--ui-modal-header-height",
    "--ui-modal-title-y",
    "--ui-modal-body-height",
    "--ui-modal-footer-y",
    "--ui-modal-close-x",
    "--ui-modal-close-outset-left",
    "--ui-modal-inset-bottom",
    "--ui-modal-backdrop-x",
    "--ui-modal-title-height",
    "--ui-modal-start-x",
    "--ui-modal-start-height",
  ])("reads %s at the frame's length", (name) => {
    expect(css).toContain(`var(${name}) * var(--ui-modal-length)`);
  });

  it("fixes a viewport backdrop over the whole viewport, after the placed rule", () => {
    const rule = /:where\(\.ui-modal-backdrop\[data-ui-modal-cover="viewport"\]\) \{([^}]*)\}/.exec(
      css,
    );
    expect(rule?.[1]).toMatch(/position: fixed;\s*inset: 0;\s*width: auto;\s*height: auto;/);
    expect(css.indexOf("data-ui-modal-cover")).toBeGreaterThan(css.indexOf("data-ui-modal-placed"));
  });

  it("measures lengths at --ui-unit, or in CSS px on a projected frame", () => {
    expect(css).toMatch(
      /:where\(\.ui-modal-frame\) \{[^}]*--ui-modal-length: calc\(var\(--ui-unit, 1\) \* 1px\);/,
    );
    expect(css).toMatch(
      /:where\(\.ui-modal-frame\[data-ui-modal-projected\]\) \{\s*--ui-modal-length: 1px;\s*\}/,
    );
    expect(css).toContain("var(--ui-modal-inset-left, var(--ui-modal-inset-side))");
    expect(css).toContain(
      ":where(.ui-modal-card:not([data-ui-modal-footer], [data-ui-modal-measuring]) > .ui-modal-footer)",
    );
    expect(css).toMatch(
      /\[data-ui-modal-scroll="game"\] > \.ui-modal-body\) \{[^}]*overflow: visible;[^}]*touch-action: none;/,
    );
  });

  it("matches with zero specificity and holds no fixed lengths, colours or rings", () => {
    for (const selector of css.match(/^[^\s@}][^{]*\{/gm) ?? []) {
      expect(selector).toMatch(/^:where\(/);
    }
    expect(css.replace(/\* -?1px\)/g, "").replace("--ui-modal-length: 1px;", "")).not.toMatch(
      /\d(px|rem|em)\b/,
    );
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba?\(|\b(box-shadow|border(-color)?)\s*:/i);
    expect(css).toMatch(/\.ui-modal-close\)::before\s*\{[^}]*content: "";[^}]*position: absolute;/);
    expect(css).not.toMatch(/\.ui-modal-card\)\s*\{[^}]*overflow/);
  });

  it("fills the skin layer from the cardFace slot inside a theme root, inside its border", () => {
    const rule = /:where\(\[data-ui-theme\] \.ui-modal-skin\) \{([^}]*)\}/.exec(css)?.[1];
    expect(rule?.replace(/\s+/g, " ").trim()).toBe(
      `background-color: var(${colourProperty("cardFace")}, transparent); background-clip: padding-box;`,
    );
    expect(css.match(/background-color/g)).toHaveLength(3);
  });

  it("paints no dim on a frame backdrop under a covered child of the modal layer's root", () => {
    expect(css).toMatch(
      /:where\(\[data-ui-modal-covered\] \.ui-modal-backdrop\) \{\s*background-color: transparent;\s*\}/,
    );
  });

  it("clips the start slot without a scroll container, and measures it at max-content", () => {
    expect(css).toMatch(
      /:where\(\.ui-modal-start, \.ui-modal-end\) \{[^}]*position: absolute;[^}]*overflow: clip;/,
    );
    expect(css).toMatch(
      new RegExp(
        String.raw`:where\(\.ui-modal-start\[data-ui-modal-measuring\], ` +
          String.raw`\.ui-modal-end\[data-ui-modal-measuring\]\) \{\s*width: max-content;` +
          String.raw`\s*height: auto;\s*\}`,
      ),
    );
    expect(css).not.toMatch(/forced-colors/);
  });
});

describe("a header start slot", () => {
  // Ada's Station balances, measured at 124.4 by 19.6 base px.
  function balances(frame: ModalFrameView, size = { height: 19.6, width: 124.4 }) {
    const element = document.createElement("div");
    for (const [key, amount] of [
      ["stardust", 12450],
      ["ore", 37],
    ] as const) {
      const part = document.createElement("span");
      part.dataset.balance = key;
      part.textContent = String(amount);
      element.append(part);
    }
    const measuring: boolean[] = [];
    layoutBox(frame.startSlot, size, () => {
      measuring.push(frame.startSlot.hasAttribute("data-ui-modal-measuring"));
    });
    return { element, measuring };
  }

  it("measures the game's start content in its slot before the title and centres the title", () => {
    const { close, frame } = page();
    const start = balances(frame);
    height(frame.title, 28);
    height(frame.content, 100);
    const { frame: layout } = frame.layout(CONTEXT, { close, start: { content: start.element } });
    expect(start.measuring).toEqual([true]);
    expect(frame.startSlot.hasAttribute("data-ui-modal-measuring")).toBe(false);
    expect([...frame.header.children]).toEqual([frame.startSlot, frame.title]);
    expect([...frame.startSlot.childNodes]).toEqual([start.element]);
    expect(frame.startSlot.className).toBe(MODAL_START_CLASS);
    // 16 + 125 + 8 = 149 each side of the 500 card, past the close clearance of 50.
    expect(layout.start).toEqual({ height: 20, width: 125, x: 246, y: layout.card.y + 20 });
    expect(layout.title).toEqual({ height: 28, width: 202, x: 379, y: layout.card.y + 16 });
    expect(value(frame.card, "--ui-modal-title-width")).toBe("202");
    expect(value(frame.card, "--ui-modal-title-x")).toBe("149");
    expect(
      ["x", "y", "width", "height"].map((field) =>
        value(frame.startSlot, `--ui-modal-start-${field}`),
      ),
    ).toEqual(["16", "20", "125", "20"]);
    expect(frame.card.getAttribute("style")).not.toContain("start");
  });

  it("keeps the slot out of the dialog's name and description, with the close control last", () => {
    const { close, frame, leave, root, stay } = page();
    const start = balances(frame);
    const shop = document.createElement("button");
    start.element.append(shop);
    height(frame.title, 28);
    height(frame.content, 100);
    frame.layout(CONTEXT, {
      close,
      footer: {
        actions: [
          { element: stay, role: "secondary", size: { height: 48, width: 80 } },
          { element: leave, role: "primary", size: { height: 48, width: 90 } },
        ],
      },
      start: { content: start.element },
    });
    expect(frame.card.getAttribute("aria-labelledby")).toBe("leave-title");
    expect(frame.card.getAttribute("aria-describedby")).toBe("leave-text");
    expect(frame.startSlot.id).toBe("");
    expect(frame.title.contains(start.element)).toBe(false);
    expect(frame.card.lastElementChild).toBe(close);
    // A focusable item in the slot is the card's first tab stop, in document order.
    const layer = createModalLayer(root);
    frame.open({ close: vi.fn(), focus: stay, layer });
    const order = [1, 2, 3, 4].map(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Tab" }),
      );
      return document.activeElement;
    });
    expect(order).toEqual([leave, close, shop, stay]);
    layer.dispose();
  });

  it("tabs from the start slot through the footer in screen order to the close control", () => {
    const { close, frame, leave, root, stay } = page();
    // The game appends its primary first; the footer puts it on the right, after Stay.
    frame.footer.element.prepend(leave);
    const start = balances(frame);
    const shop = document.createElement("button");
    start.element.append(shop);
    const more = document.createElement("button");
    frame.content.append(more);
    height(frame.title, 28);
    height(frame.content, 100);
    const parts = {
      close,
      footer: {
        actions: [
          { element: leave, role: "primary", size: { height: 48, width: 90 } },
          { element: stay, role: "secondary", size: { height: 48, width: 80 } },
        ],
      },
      start: { content: start.element },
    } as const;
    const { footer } = frame.layout(CONTEXT, parts);
    const x = (element: HTMLElement) => {
      const action = footer!.actions.find(({ key }) => key === element)!;
      return action.hidden ? Number.NaN : action.face.x;
    };
    expect(x(stay)).toBeLessThan(x(leave));
    expect([...frame.card.querySelectorAll("button")]).toEqual([shop, more, stay, leave, close]);
    // A later layout keeps the start slot first and the close control last.
    frame.layout(CONTEXT, parts);
    expect([...frame.card.querySelectorAll("button")]).toEqual([shop, more, stay, leave, close]);
    const layer = createModalLayer(root);
    frame.open({ close: vi.fn(), focus: shop, layer });
    const order = [1, 2, 3, 4, 5].map(() => {
      document.activeElement!.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Tab" }),
      );
      return document.activeElement;
    });
    expect(order).toEqual([more, stay, leave, close, shop]);
    layer.dispose();
  });

  it("takes the game's given size, which a projected frame requires", () => {
    const frame = createModalFrame(document, { id: "station", title: "Station" });
    document.body.append(frame.element);
    const start = balances(frame);
    const project = { x: (edge: number) => 3 * edge, y: (edge: number) => 3 * edge + 1 };
    const context = {
      content: { height: 640, width: 360, x: 0, y: 0 },
      project,
      variant: "page",
    } as const;
    const sizes = { body: 200, title: { height: 28 } };
    expect(() =>
      frame.layout(context, { ...sizes, start: { content: start.element, width: 125 } }),
    ).toThrow(RangeError);
    expect(frame.startSlot.isConnected).toBe(false);
    const { frame: layout, units } = frame.layout(context, {
      ...sizes,
      start: { content: start.element, height: 20, width: 125 },
    });
    expect(start.measuring).toEqual([]);
    expect(units.start).toEqual({ height: 20, width: 125, x: 16, y: 20 });
    expect(layout.start).toEqual({ height: 60, width: 375, x: 48, y: 61 });
    expect(units.title).toEqual({ height: 28, width: 62, x: 149, y: 16 });
    expect(value(frame.startSlot, "--ui-modal-start-x")).toBe("48");
    expect(value(frame.startSlot, "--ui-modal-start-y")).toBe("60");
  });

  it("refuses start content that leaves the title no room, and invalid start content", () => {
    const { close, frame } = page();
    const start = balances(frame, { height: 20, width: 300 });
    height(frame.title, 28);
    height(frame.content, 100);
    expect(() => frame.layout(CONTEXT, { close, start: { content: start.element } })).toThrow(
      new RangeError("The modal frame leaves no room for its title or body"),
    );
    // A slot added for that layout comes out again.
    expect(frame.startSlot.isConnected).toBe(false);
    expect([...frame.header.children]).toEqual([frame.title]);
    expect(() =>
      frame.layout(CONTEXT, { close, start: { content: start.element, height: 20, width: 226 } }),
    ).toThrow(RangeError);
    for (const content of [close, frame.content, frame.card, frame.element]) {
      expect(() => frame.layout(CONTEXT, { close, start: { content } })).toThrow(RangeError);
    }
    expect(() =>
      frame.layout({ ...CONTEXT, start: { height: 20, width: 20 } } as never, { close }),
    ).toThrow(RangeError);
    expect(start.measuring).toEqual([true]);
    expect(frame.startSlot.isConnected).toBe(false);
  });

  it("takes the slot out on a later layout without it, as if it had never been laid out", () => {
    const parts = page();
    const { close, frame, leave, stay } = parts;
    const start = balances(frame);
    layOut(frame, parts);
    const before = frame.element.outerHTML;
    const footer = {
      actions: [
        { element: stay, role: "secondary", size: { height: 48, width: 80 } },
        { element: leave, role: "primary", size: { height: 48, width: 90 } },
      ],
    } as const;
    frame.layout(CONTEXT, { close, footer, start: { content: start.element } });
    // Laid out again with the same content, the slot stays in place.
    const slot = frame.header.firstChild;
    frame.layout(CONTEXT, { close, footer, start: { content: start.element } });
    expect(frame.header.firstChild).toBe(slot);
    layOut(frame, parts);
    expect(frame.element.outerHTML).toBe(before);
    expect(start.element.isConnected).toBe(false);
    frame.layout(CONTEXT, { close, footer, start: { content: start.element } });
    frame.dispose();
    expect(frame.startSlot.isConnected).toBe(false);
    expect(start.element.isConnected).toBe(false);
  });
});

describe("frames without start content", () => {
  // The DOM and layouts GameKit 0.97.0 gave four frames without start content: a titled card with
  // a kit footer (two actions at the edges, as align edges keeps them), an untitled card with a
  // placed backdrop, a projected page with the game's title and footer, and a full-screen frame
  // with insets.
  const BASELINE = JSON.parse(
    readFileSync(join(import.meta.dirname, "modalFrame.baseline.json"), "utf8"),
  ) as readonly {
    readonly frame: unknown;
    readonly html: string;
    readonly name: string;
    readonly units: unknown;
  }[];

  function baselineFrames() {
    const screen = { height: 540, width: 960, x: 0, y: 0 };
    const face = { height: 24, width: 24, x: 6, y: 6 };
    const cases: { frame: unknown; html: string; name: string; units: unknown }[] = [];
    const add = (
      name: string,
      frame: ReturnType<typeof createModalFrame>,
      result: { frame: unknown; units: unknown },
    ) => {
      cases.push({ frame: result.frame, html: frame.element.outerHTML, name, units: result.units });
      frame.dispose();
      document.body.replaceChildren();
      vi.restoreAllMocks();
    };
    const leave = createModalFrame(document, {
      cardClassName: "game-card",
      description: "Leave the walk?",
      id: "leave",
      skinClassName: "ui-frame",
      title: "Leave",
    });
    const close = document.createElement("button");
    close.setAttribute("aria-label", "Close");
    const stay = document.createElement("button");
    const go = document.createElement("button");
    leave.footer.element.append(stay, go);
    document.body.append(leave.element);
    height(leave.title, 28);
    height(leave.content, 100);
    add(
      "titled card",
      leave,
      leave.layout(
        { close: { face }, content: screen, families: { medium: 500 }, family: "medium" },
        {
          close,
          footer: {
            actions: [
              { element: stay, role: "secondary", size: { height: 48, width: 80 } },
              { element: go, role: "primary", size: { height: 48, width: 90 } },
            ],
            context: { align: "edges" },
          },
        },
      ),
    );
    const stages = createModalFrame(document, { id: "stages", label: "Stage select" });
    document.body.append(stages.element);
    height(stages.content, 40);
    add(
      "untitled card",
      stages,
      stages.layout({
        backdrop: { height: 600, width: 1100, x: -70, y: -30 },
        content: { height: 500, width: 900, x: 30, y: 20 },
        families: { small: 400 },
        family: "small",
        gap: 6,
        margin: 24,
        padding: 12,
      }),
    );
    const shop = createModalFrame(document, { id: "shop", title: "Pet shop" });
    document.body.append(shop.element);
    add(
      "projected page",
      shop,
      shop.layout(
        {
          content: { height: 520, width: 360, x: 0, y: 40 },
          insets: { bottom: 12, side: 8 },
          project: { x: (edge) => 3 * edge, y: (edge) => 3 * edge + 1 },
          variant: "page",
        },
        { body: 600, footer: { height: 48 }, scroll: "game", title: { height: 15, inset: 24 } },
      ),
    );
    const settings = createModalFrame(document, {
      description: "Sound and motion",
      id: "settings",
      title: "Settings",
    });
    const back = document.createElement("button");
    document.body.append(settings.element);
    height(settings.title, 56);
    height(settings.content, 300);
    add(
      "full screen",
      settings,
      settings.layout(
        {
          close: { face },
          content: screen,
          insets: { bottom: 20, side: 24 },
          variant: "fullScreen",
        },
        { bodyOutset: 6, close: back, footer: { height: 48 }, title: { inkOffset: 2, inset: 12 } },
      ),
    );
    return cases;
  }

  it("lays out each frame and its DOM exactly as before", () => {
    const frames = baselineFrames();
    expect(frames.map(({ name }) => name)).toEqual(BASELINE.map(({ name }) => name));
    for (const [index, frame] of frames.entries()) {
      expect(frame).toStrictEqual(BASELINE[index]);
    }
  });
});

describe("header end content, a lead column and a bleeding body", () => {
  const twoActions = (parts: ReturnType<typeof page>) => ({
    actions: [
      { element: parts.stay, role: "secondary", size: { height: 48, width: 80 } },
      { element: parts.leave, role: "primary", size: { height: 48, width: 90 } },
    ] as const,
  });

  it("places end content the gap before the close, with the close still last", () => {
    const parts = page();
    const { close, frame, leave, stay } = parts;
    const skip = document.createElement("button");
    layoutBox(frame.endSlot, { height: 23.6, width: 59.2 });
    height(frame.title, 28);
    height(frame.content, 100);
    const { frame: layout } = frame.layout(CONTEXT, {
      close,
      end: { content: skip },
      footer: twoActions(parts),
    });
    expect([...frame.header.children]).toEqual([frame.title, frame.endSlot]);
    expect(frame.endSlot.className).toBe(MODAL_END_CLASS);
    expect(layout.end).toEqual({ height: 24, width: 60, x: 230 + 390, y: layout.card.y + 18 });
    expect(
      ["x", "y", "width", "height"].map((field) => value(frame.endSlot, `--ui-modal-end-${field}`)),
    ).toEqual(["390", "18", "60", "24"]);
    const order = [...frame.card.querySelectorAll("button")];
    expect(order).toEqual([skip, stay, leave, close]);
    frame.layout(CONTEXT, { close, footer: twoActions(parts) });
    expect(frame.endSlot.isConnected).toBe(false);
    expect(skip.isConnected).toBe(false);
  });

  it("holds a lead column beside the body and footer, and takes it out again", () => {
    const parts = page();
    const { close, frame } = parts;
    const portrait = document.createElement("div");
    height(frame.title, 28);
    height(frame.content, 100);
    const { frame: layout } = frame.layout(
      { ...CONTEXT, lead: 200 },
      { close, footer: twoActions(parts), lead: { content: portrait, height: 300 } },
    );
    expect([...frame.card.children].map((child) => child.classList[0])).toEqual([
      MODAL_SKIN_CLASS,
      MODAL_HEADER_CLASS,
      MODAL_LEAD_CLASS,
      MODAL_BODY_CLASS,
      MODAL_FOOTER_CLASS,
      MODAL_CLOSE_CLASS,
    ]);
    expect(layout.lead).toEqual({ height: 300, width: 200, x: 246, y: layout.card.y + 60 });
    expect(value(frame.leadSlot, "--ui-modal-lead-x")).toBe("16");
    expect(value(frame.card, "--ui-modal-inset-left")).toBe("8");
    expect(value(frame.card, "--ui-modal-body-width")).toBe("284");
    expect(() => frame.layout(CONTEXT, { close, lead: { content: portrait } })).toThrow(RangeError);
    layOut(frame, parts);
    expect(frame.leadSlot.isConnected).toBe(false);
    expect(value(frame.card, "--ui-modal-inset-left")).toBe("");
  });

  it("marks a bleeding full-screen body and drops its insets", () => {
    const { close, frame } = page();
    height(frame.title, 28);
    height(frame.content, 100);
    const { frame: layout } = frame.layout(
      {
        bleed: true,
        close: CONTEXT.close,
        content: { height: 400, width: 800, x: 0, y: 0 },
        variant: "fullScreen",
      },
      { close },
    );
    expect(layout.body).toEqual({ height: 400, width: 800, x: 0, y: 0 });
    expect(frame.card.hasAttribute("data-ui-modal-bleed")).toBe(true);
    expect(
      ["left", "right", "bottom"].map((side) => value(frame.card, `--ui-modal-inset-${side}`)),
    ).toEqual(["0", "0", "0"]);
  });

  it("sizes a title to its measured content, such as a pill, centred on the card", () => {
    const { close, frame } = page();
    layoutBox(frame.title, { height: 28, width: 120.4 });
    height(frame.content, 100);
    const { frame: layout } = frame.layout(CONTEXT, { close, title: { width: "content" } });
    expect(layout.title).toMatchObject({ width: 121, x: 230 + 189 });
    expect(value(frame.card, "--ui-modal-title-width")).toBe("121");
    expect(frame.title.hasAttribute("data-ui-modal-measuring")).toBe(false);
    expect(() =>
      frame.layout(
        { ...CONTEXT, project: { x: (x) => x, y: (y) => y } },
        { body: 10, close, title: { height: 28, width: "content" } },
      ),
    ).toThrow(RangeError);
  });
});
