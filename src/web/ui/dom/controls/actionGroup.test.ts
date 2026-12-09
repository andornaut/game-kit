// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";

import type { ButtonSize } from "../../../../ui/actions/buttonLayout.ts";
import {
  ACTION_CLASS,
  ACTION_GROUP_CLASS,
  ACTION_MEASURING_ATTRIBUTE,
  ACTION_MIDDLE_CLASS,
  type ArrangeAction,
  bindActionGroupFit,
  createActionGroup,
  createPressContext,
  type DomAction,
  refitWithin,
  watchRefits,
  wrapFaces,
} from "./actionGroup.ts";

function fixture() {
  const group = createActionGroup(document, { className: "game-actions" });
  const back = document.createElement("button");
  const ok = document.createElement("button");
  ok.className = "game-primary";
  group.element.append(ok, back);
  document.body.append(group.element);
  return { back, group, ok };
}

const value = (element: HTMLElement, name: string) => element.style.getPropertyValue(name);

describe("createActionGroup", () => {
  it("places each action by its face and press outsets in screen order", () => {
    const { back, group, ok } = fixture();
    expect(group.element.classList.contains(ACTION_GROUP_CLASS)).toBe(true);
    expect(group.element.classList.contains("game-actions")).toBe(true);
    const arrangement = group.arrange({ width: 201 }, [
      { element: ok, role: "primary", size: { height: 48, width: 50 } },
      { element: back, role: "secondary", size: { height: 48, width: 60 } },
    ]);
    expect(arrangement.axis).toBe("row");
    expect(group.element.dataset.uiActionAxis).toBe("row");
    expect(group.element.dataset.uiActionVariant).toBe("group");
    expect(group.element.dataset.uiActionGap).toBe("standard");
    expect(value(group.element, "--ui-action-group-width")).toBe("201");
    expect(value(group.element, "--ui-action-group-height")).toBe("48");
    expect(value(back, "--ui-action-x")).toBe("37");
    expect(value(ok, "--ui-action-x")).toBe("113");
    expect(value(back, "--ui-action-outset-right")).toBe("8");
    expect(value(ok, "--ui-action-outset-left")).toBe("8");
    expect(value(ok, "--ui-action-outset-right")).toBe("12");
    expect(ok.className).toBe(`game-primary ${ACTION_CLASS}`);
    expect([...group.element.children]).toEqual([back, ok]);
    group.element.remove();
  });

  it("leaves hidden actions out of the layout", () => {
    const { back, group, ok } = fixture();
    back.hidden = true;
    group.arrange({ width: 100 }, [
      { element: ok, role: "primary", size: { height: 48, width: 50 } },
      { element: back, role: "secondary", size: { height: 48, width: 60 } },
    ]);
    expect(value(ok, "--ui-action-x")).toBe("25");
    expect(value(back, "--ui-action-x")).toBe("");
    expect(back.classList.contains(ACTION_CLASS)).toBe(true);
    group.element.remove();
  });

  it("places a footer's middle slot", () => {
    const { back, group, ok } = fixture();
    const pager = document.createElement("div");
    group.element.insertBefore(pager, ok);
    const arrangement = group.arrange(
      {
        middle: { element: pager, size: { height: 48, width: 80 } },
        variant: "footer",
        width: 300,
      },
      [
        { element: back, role: "secondary", size: { height: 48, width: 60 } },
        { element: ok, role: "primary", size: { height: 48, width: 70 } },
      ],
    );
    expect(arrangement.middle).toEqual({ height: 48, width: 80, x: 110, y: 0 });
    expect(pager.classList.contains(ACTION_MIDDLE_CLASS)).toBe(true);
    expect(value(pager, "--ui-action-x")).toBe("110");
    expect(value(ok, "--ui-action-x")).toBe("230");
    group.element.remove();
  });

  it("centres two footer actions, primary right, unless align is edges", () => {
    const { back, group, ok } = fixture();
    const actions = [
      { element: ok, role: "primary", size: { height: 48, width: 70 } },
      { element: back, role: "secondary", size: { height: 48, width: 60 } },
    ] as const;
    group.arrange({ variant: "footer", width: 301 }, actions);
    expect(group.element.dataset.uiActionVariant).toBe("footer");
    expect(value(back, "--ui-action-x")).toBe("77");
    expect(value(ok, "--ui-action-x")).toBe("153");
    expect(value(back, "--ui-action-outset-right")).toBe("8");
    expect(value(ok, "--ui-action-outset-left")).toBe("8");
    expect([...group.element.children]).toEqual([back, ok]);
    group.arrange({ align: "edges", variant: "footer", width: 301 }, actions);
    expect(value(back, "--ui-action-x")).toBe("0");
    expect(value(ok, "--ui-action-x")).toBe("231");
    expect(value(back, "--ui-action-outset-right")).toBe("12");
    expect(() => group.arrange({ align: "edges", width: 301 }, actions)).toThrow(RangeError);
    expect(value(ok, "--ui-action-x")).toBe("231");
    group.element.remove();
  });

  it("refuses an element outside the group before changing anything", () => {
    const { group, ok } = fixture();
    const stranger = document.createElement("button");
    expect(() =>
      group.arrange({ width: 200 }, [
        { element: ok, role: "primary", size: { height: 48, width: 50 } },
        { element: stranger, role: "secondary", size: { height: 48, width: 50 } },
      ]),
    ).toThrow(RangeError);
    expect(() =>
      group.arrange({ width: 20 }, [
        { element: ok, role: "primary", size: { height: 48, width: 50 } },
      ]),
    ).toThrow(RangeError);
    expect(ok.getAttribute("style")).toBeNull();
    expect(group.element.hasAttribute("data-ui-action-axis")).toBe(false);
    group.element.remove();
  });

  it("clears actions it no longer places and everything on dispose", () => {
    const { back, group, ok } = fixture();
    const both = [
      { element: ok, role: "primary" as const, size: { height: 48, width: 50 } },
      { element: back, role: "secondary" as const, size: { height: 48, width: 60 } },
    ];
    group.arrange({ width: 200 }, both);
    group.arrange({ width: 200 }, both.slice(0, 1));
    expect(back.classList.contains(ACTION_CLASS)).toBe(false);
    expect(value(back, "--ui-action-x")).toBe("");
    group.dispose();
    group.dispose();
    expect(ok.className).toBe("game-primary");
    expect(value(ok, "--ui-action-outset-top")).toBe("");
    expect(() => group.arrange({ width: 200 }, both)).toThrow(Error);
    group.element.remove();
  });

  it("measures natural faces in whole base px with placement suspended", () => {
    const { back, group, ok } = fixture();
    group.element.style.setProperty("--ui-unit", "1.25");
    ok.style.cssText =
      "box-sizing: content-box; width: 61.5px; height: 55.5px; padding: 1.25px 1.5px; border: 1px solid";
    back.style.cssText =
      "box-sizing: border-box; width: 75.0000001px; height: 60px; padding: 4px; border: 1px solid";
    const seen: boolean[] = [];
    const rect = (width: number, height: number) => () => {
      seen.push(group.element.hasAttribute(ACTION_MEASURING_ATTRIBUTE));
      return { height, width } as DOMRect;
    };
    vi.spyOn(ok, "getBoundingClientRect").mockImplementation(rect(60, 66.5));
    vi.spyOn(back, "getBoundingClientRect").mockImplementation(rect(60, 75.0000001));
    expect(group.measure([ok, back])).toEqual([
      { height: 48, width: 54 },
      { height: 48, width: 60 },
    ]);
    expect(seen).toEqual([true, true]);
    expect(group.element.hasAttribute(ACTION_MEASURING_ATTRIBUTE)).toBe(false);
    group.element.remove();
  });
});

describe("arrangeGrid", () => {
  it("places rows of columns by the pure grid, as a group", () => {
    const group = createActionGroup(document);
    const buttons = ["a", "b", "c"].map(() => document.createElement("button"));
    group.element.append(...buttons);
    const grid = group.arrangeGrid(
      { cellWidth: "fill", columns: 2, width: 216 },
      buttons.map((element) => ({ element, role: "secondary", size: { height: 48, width: 60 } })),
    );
    expect([grid.columns, grid.rows]).toEqual([2, 2]);
    expect(group.element.dataset.uiActionAxis).toBe("grid");
    expect(group.element.dataset.uiActionVariant).toBe("group");
    expect(value(group.element, "--ui-action-group-height")).toBe("104");
    expect(value(buttons[1]!, "--ui-action-x")).toBe("116");
    expect(value(buttons[2]!, "--ui-action-x")).toBe("58");
    expect(value(buttons[2]!, "--ui-action-outset-top")).toBe("4");
  });
});

describe("screen order", () => {
  const size = (width: number) => ({ height: 48, width });
  function buttons(names: readonly string[]) {
    const group = createActionGroup(document);
    const elements = Object.fromEntries(
      names.map((name) => {
        const element = document.createElement("button");
        element.textContent = name;
        return [name, element];
      }),
    );
    document.body.append(group.element);
    return { elements, group };
  }
  const names = (group: ReturnType<typeof createActionGroup>) =>
    [...group.element.children].map((child) => child.textContent);
  // The mutation records a callback receives for changes to group's children during change.
  function mutations(group: ReturnType<typeof createActionGroup>, change: () => void) {
    const observer = new MutationObserver(() => undefined);
    observer.observe(group.element, { childList: true });
    change();
    const records = observer.takeRecords();
    observer.disconnect();
    return records;
  }

  it("puts a primary appended first last in a row, and keeps a group in order unchanged", () => {
    const { elements, group } = buttons(["OK", "Back", "Help"]);
    group.element.append(elements.OK!, elements.Back!, elements.Help!);
    const actions = [
      { element: elements.OK!, role: "primary", size: size(50) },
      { element: elements.Back!, role: "secondary", size: size(60) },
      { element: elements.Help!, role: "secondary", size: size(60) },
    ] as const;
    expect(mutations(group, () => group.arrange({ width: 300 }, actions))).not.toEqual([]);
    expect(names(group)).toEqual(["Back", "Help", "OK"]);
    const x = (name: string) => Number(value(elements[name]!, "--ui-action-x"));
    expect(x("Back") < x("Help") && x("Help") < x("OK")).toBe(true);
    expect(mutations(group, () => group.arrange({ width: 300 }, actions))).toEqual([]);
    group.element.remove();
  });

  it("puts a footer's middle slot appended last between the secondary and the primary", () => {
    const { elements, group } = buttons(["OK", "Back", "Pager"]);
    group.element.append(elements.OK!, elements.Back!, elements.Pager!);
    const context = {
      middle: { element: elements.Pager!, size: size(80) },
      variant: "footer",
    } as const;
    const actions = [
      { element: elements.OK!, role: "primary", size: size(70) },
      { element: elements.Back!, role: "secondary", size: size(60) },
    ] as const;
    expect(group.arrange({ ...context, width: 300 }, actions).axis).toBe("row");
    expect(names(group)).toEqual(["Back", "Pager", "OK"]);
    // Stacked, the middle slot is on top.
    expect(group.arrange({ ...context, width: 100 }, actions).axis).toBe("stack");
    expect(names(group)).toEqual(["Pager", "Back", "OK"]);
    group.element.remove();
  });

  it("puts footer edge actions and the middle slot at their screen places", () => {
    const { elements, group } = buttons(["Next", "Pager", "OK", "Previous"]);
    group.element.append(elements.Next!, elements.Pager!, elements.OK!, elements.Previous!);
    const context = {
      middle: { element: elements.Pager!, size: size(80) },
      variant: "footer",
    } as const;
    const actions = [
      { edge: "end", element: elements.Next!, role: "secondary", size: size(60) },
      { element: elements.OK!, role: "primary", size: size(70) },
      { edge: "start", element: elements.Previous!, role: "secondary", size: size(60) },
    ] as const;
    expect(group.arrange({ ...context, width: 420 }, actions).axis).toBe("row");
    const x = (name: string) => Number(value(elements[name]!, "--ui-action-x"));
    expect(["Previous", "Pager", "OK", "Next"].map(x)).toEqual([0, 170, 274, 360]);
    expect(names(group)).toEqual(["Previous", "Pager", "OK", "Next"]);
    // Stacked: the middle slot, the start action, the primary, then the end action.
    expect(group.arrange({ ...context, width: 100 }, actions).axis).toBe("stack");
    expect(names(group)).toEqual(["Pager", "Previous", "OK", "Next"]);
    // A lone end action follows the middle slot; a lone start action precedes it.
    elements.OK!.hidden = true;
    elements.Previous!.hidden = true;
    group.arrange({ ...context, width: 420 }, actions);
    expect(names(group).filter((name) => !elements[name!]!.hidden)).toEqual(["Pager", "Next"]);
    elements.Previous!.hidden = false;
    elements.Next!.hidden = true;
    group.arrange({ ...context, width: 420 }, actions);
    expect(names(group).filter((name) => !elements[name!]!.hidden)).toEqual(["Previous", "Pager"]);
    group.element.remove();
  });

  it("keeps focus on an action that an edge moves, the others moving around it", () => {
    const { elements, group } = buttons(["Next", "Previous"]);
    group.element.append(elements.Next!, elements.Previous!);
    elements.Next!.focus();
    const blurs = vi.fn();
    elements.Next!.addEventListener("blur", blurs);
    group.arrange({ variant: "footer", width: 300 }, [
      { edge: "end", element: elements.Next!, role: "secondary", size: size(60) },
      { edge: "start", element: elements.Previous!, role: "secondary", size: size(60) },
    ]);
    expect(names(group)).toEqual(["Previous", "Next"]);
    expect(value(elements.Next!, "--ui-action-x")).toBe("240");
    expect(document.activeElement).toBe(elements.Next);
    expect(blurs).not.toHaveBeenCalled();
    expect(() =>
      group.arrange({ width: 300 }, [
        { edge: "start", element: elements.Previous!, role: "secondary", size: size(60) },
      ]),
    ).toThrow(RangeError);
    group.element.remove();
  });

  it("puts a grid in rows, each left to right", () => {
    const { elements, group } = buttons(["OK", "A", "B", "C"]);
    group.element.append(elements.OK!, elements.C!, elements.B!, elements.A!);
    const grid = group.arrangeGrid({ cellWidth: "fill", columns: 2, width: 216 }, [
      { element: elements.OK!, role: "primary", size: size(60) },
      { element: elements.A!, role: "secondary", size: size(60) },
      { element: elements.B!, role: "secondary", size: size(60) },
      { element: elements.C!, role: "secondary", size: size(60) },
    ]);
    expect([grid.columns, grid.rows]).toEqual([2, 2]);
    expect(names(group)).toEqual(["A", "B", "C", "OK"]);
    const place = (name: string) =>
      ["y", "x"].map((field) => Number(value(elements[name]!, `--ui-action-${field}`)));
    expect(["A", "B", "C", "OK"].map(place)).toEqual([
      [0, 0],
      [0, 116],
      [56, 0],
      [56, 116],
    ]);
    group.element.remove();
  });

  it("keeps each hidden action after the visible action before it in the caller's order", () => {
    const { elements, group } = buttons(["OK", "Gone", "Back", "Lost", "Help"]);
    group.element.append(
      elements.Help!,
      elements.Back!,
      elements.Lost!,
      elements.OK!,
      elements.Gone!,
    );
    elements.Gone!.hidden = true;
    elements.Lost!.hidden = true;
    group.arrange({ width: 300 }, [
      { element: elements.Gone!, role: "secondary", size: size(60) },
      { element: elements.OK!, role: "primary", size: size(50) },
      { element: elements.Back!, role: "secondary", size: size(60) },
      { element: elements.Lost!, role: "secondary", size: size(60) },
      { element: elements.Help!, role: "secondary", size: size(60) },
    ]);
    // Gone comes before any visible action; Lost follows Back.
    expect(names(group)).toEqual(["Gone", "Back", "Lost", "Help", "OK"]);
    group.element.remove();
  });

  it("never moves other child nodes", () => {
    const { elements, group } = buttons(["OK", "Back"]);
    const note = document.createElement("span");
    group.element.append(elements.OK!, note, elements.Back!);
    const records = mutations(group, () =>
      group.arrange({ width: 200 }, [
        { element: elements.OK!, role: "primary", size: size(50) },
        { element: elements.Back!, role: "secondary", size: size(60) },
      ]),
    );
    expect(names(group).filter((name) => name !== "")).toEqual(["Back", "OK"]);
    expect(records.flatMap((record) => [...record.removedNodes])).not.toContain(note);
    group.element.remove();
  });

  it("keeps focus on the focused action, moving the others around it", () => {
    const { elements, group } = buttons(["OK", "Back", "Help"]);
    group.element.append(elements.OK!, elements.Back!, elements.Help!);
    const actions = [
      { element: elements.OK!, role: "primary", size: size(50) },
      { element: elements.Back!, role: "secondary", size: size(60) },
      { element: elements.Help!, role: "secondary", size: size(60) },
    ] as const;
    elements.OK!.focus();
    const blurs = vi.fn();
    elements.OK!.addEventListener("blur", blurs);
    const records = mutations(group, () => group.arrange({ width: 300 }, actions));
    expect(names(group)).toEqual(["Back", "Help", "OK"]);
    expect(document.activeElement).toBe(elements.OK);
    expect(blurs).not.toHaveBeenCalled();
    expect(records.flatMap((record) => [...record.removedNodes])).not.toContain(elements.OK);
    group.element.remove();
  });

  it("moves with moveBefore where the browser has it", () => {
    const { elements, group } = buttons(["OK", "Back"]);
    group.element.append(elements.OK!, elements.Back!);
    const moveBefore = vi.fn(function (this: HTMLElement, node: Node, child: Node | null) {
      this.insertBefore(node, child);
    });
    Object.defineProperty(group.element, "moveBefore", { configurable: true, value: moveBefore });
    group.arrange({ width: 200 }, [
      { element: elements.OK!, role: "primary", size: size(50) },
      { element: elements.Back!, role: "secondary", size: size(60) },
    ]);
    expect(names(group)).toEqual(["Back", "OK"]);
    expect(moveBefore).toHaveBeenCalledTimes(1);
    group.element.remove();
  });
});

describe("createPressContext", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Every box is placed in px at --ui-unit 2 from the root's corner at (10, 20).
  const at = (element: Element, x: number, y: number, width: number, height: number) =>
    vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
      bottom: 20 + y + height,
      height,
      left: 10 + x,
      right: 10 + x + width,
      top: 20 + y,
      width,
      x: 10 + x,
      y: 20 + y,
    } as DOMRect);

  function cheats() {
    const root = document.createElement("div");
    root.style.setProperty("--ui-unit", "2");
    const stack = createActionGroup(document);
    const unlock = document.createElement("button");
    stack.element.append(unlock);
    const row = document.createElement("button");
    const footer = createActionGroup(document);
    const back = document.createElement("button");
    footer.element.append(back);
    root.append(stack.element, row, footer.element);
    document.body.append(root);
    at(root, 0, 0, 400, 400);
    at(stack.element, 0, 0, 200, 96);
    at(row, 0, 120, 200, 96);
    at(footer.element, 0, 240, 200, 96);
    const size = { height: 48, width: 60 };
    const arrange = () => {
      stack.arrange({ width: 100 }, [{ element: unlock, role: "secondary", size }]);
      footer.arrange({ width: 100 }, [{ element: back, role: "secondary", size }]);
    };
    return { arrange, back, footer, root, row, stack, unlock };
  }

  it("clamps groups toward a form row between them, so no stacking order is needed", () => {
    const { arrange, back, footer, root, row, stack, unlock } = cheats();
    arrange();
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("12");
    const context = createPressContext(root);
    context.add(stack);
    context.add(row);
    // A wrapping view, as a modal frame's footer is, is its group.
    context.add({ ...footer });
    context.apply();
    // The row is 12 base px below the stack's face and above Back's.
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("6");
    expect(value(back, "--ui-action-outset-top")).toBe("6");
    expect(value(unlock, "--ui-action-outset-top")).toBe("12");
    arrange();
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("6");
    row.hidden = true;
    context.apply();
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("12");
    row.hidden = false;
    context.apply();
    context.remove(stack);
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("12");
    context.dispose();
    expect(value(back, "--ui-action-outset-top")).toBe("12");
    root.remove();
  });

  it("measures members in a turned frame in the frame's axes", () => {
    const { arrange, back, footer, root, row, stack, unlock } = cheats();
    // <body> as frameTurnLandscapeGame.css draws it on a 390x844 portrait page, turned by 90:
    // the frame's x runs down the page and its y from right to left.
    const read = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
      target === document.body
        ? ({ transform: "matrix(0, 1, -1, 0, 390, 0)" } as CSSStyleDeclaration)
        : read(target, pseudo),
    );
    const turned = (element: Element, x: number, y: number, width: number, height: number) =>
      vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
        bottom: 10 + x + width,
        height: width,
        left: 390 - (20 + y) - height,
        right: 390 - (20 + y),
        top: 10 + x,
        width: height,
        x: 390 - (20 + y) - height,
        y: 10 + x,
      } as DOMRect);
    turned(document.body, -10, -20, 844, 390);
    turned(root, 0, 0, 400, 400);
    turned(stack.element, 0, 0, 200, 96);
    turned(row, 0, 120, 200, 96);
    turned(footer.element, 0, 240, 200, 96);
    arrange();
    const context = createPressContext(root);
    context.add(stack);
    context.add(row);
    context.add(footer);
    context.apply();
    expect(value(unlock, "--ui-action-outset-bottom")).toBe("6");
    expect(value(back, "--ui-action-outset-top")).toBe("6");
    context.dispose();
    root.remove();
  });

  it("measures a member at its layout position while a translate shakes it or its parent", () => {
    const { arrange, root, row, stack, unlock } = cheats();
    arrange();
    const right = () => value(unlock, "--ui-action-outset-right");
    const face =
      Number(value(unlock, "--ui-action-x")) + Number(value(unlock, "--ui-action-width"));
    // The row stands 10 base px right of the face, so their press areas meet halfway.
    const beside = (shift: number) => at(row, 2 * (face + 10) + shift, 0, 200, 96);
    const context = createPressContext(root);
    context.add(stack);
    context.add(row);
    beside(0);
    context.apply();
    expect(right()).toBe("5");
    row.style.setProperty("translate", "6px 0");
    beside(6);
    context.apply();
    expect(right()).toBe("5");
    const shaker = document.createElement("div");
    root.append(shaker);
    shaker.append(row);
    shaker.style.setProperty("translate", "-50%");
    Object.defineProperty(shaker, "offsetWidth", { value: 20 });
    beside(-4);
    context.apply();
    expect(right()).toBe("5");
    context.dispose();
    root.remove();
  });

  it("keeps a group in one context and refuses a disposed one", () => {
    const { footer, root, stack } = cheats();
    const context = createPressContext(root);
    context.add(stack);
    context.add(stack);
    expect(() => createPressContext(root).add(stack)).toThrow(RangeError);
    footer.dispose();
    expect(() => context.add(footer)).toThrow(Error);
    stack.dispose();
    context.apply();
    root.remove();
  });
});

describe("actionGroup.css", () => {
  const css = readFileSync(join(import.meta.dirname, "actionGroup.css"), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );

  it.each([
    "--ui-action-group-width",
    "--ui-action-group-height",
    "--ui-action-x",
    "--ui-action-y",
    "--ui-action-width",
    "--ui-action-height",
    "--ui-action-outset-top",
    "--ui-action-outset-right",
    "--ui-action-outset-bottom",
    "--ui-action-outset-left",
  ])("reads %s at the action length", (name) => {
    expect(css).toContain(`var(${name}) * var(--ui-action-length)`);
  });

  it("measures lengths at --ui-unit, or in CSS px on a projected group", () => {
    expect(css).toMatch(
      /\.ui-action-group \{\s*--ui-action-length: calc\(var\(--ui-unit, 1\) \* 1px\);/,
    );
    expect(css).toMatch(
      /\[data-ui-action-projected\] > :is\(\.ui-action, \.ui-action-middle\) \{\s*--ui-action-length: 1px;/,
    );
  });

  it("outsets the press area as the action's own overflow, with no fixed lengths or colours", () => {
    expect(css).toMatch(/\.ui-action::before\s*\{[^}]*content: "";[^}]*position: absolute;/);
    expect(css).toContain(`[${ACTION_MEASURING_ATTRIBUTE}]`);
    expect(css.replace(/\* -?1px\)|--ui-action-length: 1px;/g, "")).not.toMatch(/\d(px|rem|em)\b/);
    expect(css).not.toMatch(/\b(color|background|outline|box-shadow|padding)\s*:/);
  });
});

describe("bindActionGroupFit", () => {
  // A card body 300 CSS px across with 10 px padding each side, holding a group of two faces whose
  // native buttons measure 50 and 60 by 40 base px at a unit of 1, and a hidden third.
  function fitFixture() {
    const body = document.createElement("div");
    body.style.cssText = "padding: 0 10px";
    let clientWidth = 300;
    Object.defineProperty(body, "clientWidth", { get: () => clientWidth });
    const group = createActionGroup(document);
    const face = (width: number) => {
      const element = document.createElement("div");
      const button = document.createElement("button");
      button.style.cssText = `box-sizing: border-box; width: ${width}px; height: 40px`;
      element.append(button);
      group.element.append(element);
      return { button, element };
    };
    const back = face(50);
    const ok = face(60);
    const later = face(70);
    later.element.hidden = true;
    body.append(group.element);
    document.body.append(body);
    const actions = () => [
      { element: back.element, measure: back.button, role: "secondary" as const },
      { element: later.element, measure: later.button, role: "secondary" as const },
      { element: ok.element, measure: ok.button, role: "primary" as const },
    ];
    const setWidth = (width: number) => {
      clientWidth = width;
    };
    return { actions, back, body, group, later, ok, setWidth };
  }

  it("measures the shown faces and fills the parent's content width, a pair centred", () => {
    const { actions, back, body, group, later, ok } = fitFixture();
    const measured = vi.spyOn(later.button, "getClientRects");
    const fit = bindActionGroupFit({}, group, actions);
    const arrangement = fit.fit()!;
    expect(arrangement.axis).toBe("row");
    expect(value(group.element, "--ui-action-group-width")).toBe("280");
    expect(value(back.element, "--ui-action-width")).toBe("50");
    expect(value(ok.element, "--ui-action-width")).toBe("60");
    expect(value(back.element, "--ui-action-x")).toBe(String((280 - 126) / 2));
    expect(measured).not.toHaveBeenCalled();
    fit.dispose();
    body.remove();
  });

  it.each([
    ["padding", {}, 300],
    ["a row", { width: "row" as const }, 126],
    ["a row in a narrow room", { room: () => 100, width: "row" as const }, 100],
    ["a forced row", { context: () => ({ axis: "row" as const }), width: "row" as const }, 126],
    ["the caller's room", { room: (shown: readonly unknown[]) => shown.length * 100 }, 200],
  ])("takes %s", (name, options, width) => {
    const { actions, body, group } = fitFixture();
    const fit = bindActionGroupFit(
      name === "padding" ? { room: "padding" } : options,
      group,
      actions,
    );
    fit.fit();
    expect(value(group.element, "--ui-action-group-width")).toBe(String(width));
    fit.dispose();
    body.remove();
  });

  it("takes the room for a row with a shown edge", () => {
    const { actions, body, group } = fitFixture();
    const fit = bindActionGroupFit(
      { context: () => ({ variant: "footer" as const }), width: "row" },
      group,
      () =>
        actions().map((action) =>
          action.role === "primary" ? { ...action, edge: "end" as const } : action,
        ),
    );
    fit.fit();
    expect(value(group.element, "--ui-action-group-width")).toBe("280");
    fit.dispose();
    body.remove();
  });

  it("fits again on resize and the caller's events until disposed", () => {
    const { actions, body, group, setWidth } = fitFixture();
    const fit = bindActionGroupFit({ events: ["game-view-scale"] }, group, actions);
    fit.fit();
    setWidth(200);
    window.dispatchEvent(new Event("resize"));
    expect(value(group.element, "--ui-action-group-width")).toBe("180");
    setWidth(160);
    window.dispatchEvent(new Event("game-view-scale"));
    expect(value(group.element, "--ui-action-group-width")).toBe("140");
    fit.dispose();
    setWidth(300);
    window.dispatchEvent(new Event("resize"));
    expect(value(group.element, "--ui-action-group-width")).toBe("140");
    body.remove();
  });

  it("fits again when the fonts finish loading and when an action is shown or hidden", async () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    try {
      const { actions, body, group, later, setWidth } = fitFixture();
      const fit = bindActionGroupFit({}, group, actions);
      fit.fit();
      setWidth(200);
      fonts.dispatchEvent(new Event("loadingdone"));
      expect(value(group.element, "--ui-action-group-width")).toBe("180");
      expect(value(later.element, "--ui-action-width")).toBe("");
      later.element.hidden = false;
      await Promise.resolve();
      expect(value(later.element, "--ui-action-width")).toBe("70");
      fit.dispose();
      setWidth(300);
      fonts.dispatchEvent(new Event("loadingdone"));
      later.element.hidden = true;
      await Promise.resolve();
      expect(value(group.element, "--ui-action-group-width")).toBe("180");
      body.remove();
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });

  it("holds one binding per group, which removes every listener it added on its group's disposal", () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    const listening = (target: EventTarget) => {
      const live = new Map<string, number>();
      const count = (type: string, step: number) => {
        live.set(type, (live.get(type) ?? 0) + step);
      };
      vi.spyOn(target, "addEventListener").mockImplementation((type) => {
        count(type, 1);
      });
      vi.spyOn(target, "removeEventListener").mockImplementation((type) => {
        count(type, -1);
      });
      return live;
    };
    const disconnect = vi.spyOn(MutationObserver.prototype, "disconnect");
    try {
      const { actions, body, group } = fitFixture();
      const windowListeners = listening(window);
      const fontListeners = listening(fonts);
      const fit = bindActionGroupFit({ events: ["game-view-scale"] }, group, actions);
      expect(Object.fromEntries(windowListeners)).toEqual({ "game-view-scale": 1, resize: 1 });
      expect(Object.fromEntries(fontListeners)).toEqual({ loadingdone: 1 });
      expect(() => bindActionGroupFit({}, group, actions)).toThrow("one fit binding");
      group.dispose();
      expect(Object.fromEntries(windowListeners)).toEqual({ "game-view-scale": 0, resize: 0 });
      expect(Object.fromEntries(fontListeners)).toEqual({ loadingdone: 0 });
      expect(disconnect).toHaveBeenCalledOnce();
      expect(fit.fit()).toBeUndefined();
      expect(() => bindActionGroupFit({}, group, actions)).toThrow("disposed");
      body.remove();
    } finally {
      vi.restoreAllMocks();
      Reflect.deleteProperty(document, "fonts");
    }
  });

  it("takes a new binding once the last is disposed", () => {
    const { actions, body, group } = fitFixture();
    bindActionGroupFit({}, group, actions).dispose();
    const fit = bindActionGroupFit({}, group, actions);
    expect(fit.fit()?.axis).toBe("row");
    group.dispose();
    body.remove();
  });

  it("wraps a face wider than the room at the height it measures at the room's width", () => {
    const { actions, back, body, group } = fitFixture();
    back.button.style.width = "100px";
    const widths: string[] = [];
    vi.spyOn(back.button, "getClientRects").mockImplementation(() => {
      widths.push(back.element.style.width);
      return [{ height: 1, width: 1 }] as unknown as DOMRectList;
    });
    const fit = bindActionGroupFit({ room: () => 80, wrap: true }, group, actions);
    fit.fit();
    expect(widths).toEqual(["", "80px"]);
    expect(back.element.style.width).toBe("");
    expect(value(back.element, "--ui-action-width")).toBe("80");
    expect(value(back.element, "--ui-action-height")).toBe("40");
    fit.dispose();
    body.remove();
  });

  it("wraps only the faces wider than the room, measured by the group's view", () => {
    const element = document.createElement("div");
    const [wide, narrow, hidden, part] = ["Trade", "Leave", "Back", "Ask"].map((label) => {
      const button = document.createElement("button");
      button.textContent = label;
      return button;
    });
    const widths: string[] = [];
    // A view's measure(), as a modal frame's footer wraps its group's to show it first.
    const measure = vi.fn((elements: readonly HTMLElement[]) =>
      elements.map((face) => {
        widths.push(`${face.textContent}:${(face === part ? wide! : face).style.width}`);
        return { height: 72, width: 90 };
      }),
    );
    const faces = wrapFaces({ element, measure }, 80, [
      { element: wide!, measure: part!, size: { height: 48, width: 120 } },
      { element: narrow!, size: { height: 48, width: 80 } },
      { element: hidden! },
    ]);
    expect(faces.map(({ size }) => size)).toEqual([
      { height: 72, width: 80 },
      { height: 48, width: 80 },
      undefined,
    ]);
    expect(widths).toEqual(["Ask:80px"]);
    expect(wide!.style.width).toBe("");
  });

  it("lets the caller set the sizes, gap and axis from the measured faces", () => {
    const { actions, back, body, group, ok } = fitFixture();
    const adjust = vi.fn(() => ({
      axis: "stack" as const,
      sizes: [{ height: 48, width: 90 }, undefined, { height: 48, width: 90 }],
    }));
    const fit = bindActionGroupFit({ adjust }, group, actions);
    expect(fit.fit()!.axis).toBe("stack");
    expect(adjust).toHaveBeenCalledWith(
      [{ height: 40, width: 50 }, undefined, { height: 40, width: 60 }],
      280,
      expect.any(Function),
    );
    expect(value(back.element, "--ui-action-height")).toBe("48");
    expect(value(ok.element, "--ui-action-width")).toBe("90");
    fit.dispose();
    body.remove();
  });

  it("arranges a grid while the caller gives one", () => {
    const { actions, body, group } = fitFixture();
    const fit = bindActionGroupFit({ grid: () => ({ columns: 2 }) }, group, actions);
    expect(fit.fit()!.axis).toBe("grid");
    fit.dispose();
    body.remove();
  });

  it("does nothing while not shown or before a shown face lays out", () => {
    const { actions, back, body, group } = fitFixture();
    let shown = false;
    const fit = bindActionGroupFit({ shown: () => shown }, group, actions);
    expect(fit.fit()).toBeUndefined();
    shown = true;
    back.button.style.width = "0px";
    expect(fit.fit()).toBeUndefined();
    expect(value(group.element, "--ui-action-group-width")).toBe("");
    fit.dispose();
    body.remove();
  });
});

describe("watchRefits", () => {
  // An outer subtree holding an inner one, each with a paragraph, every fit logged by name.
  function nested() {
    const outer = document.createElement("section");
    const inner = document.createElement("div");
    const outerText = document.createElement("p");
    const innerText = document.createElement("p");
    outerText.textContent = "Outer";
    innerText.textContent = "Inner";
    inner.append(innerText);
    outer.append(outerText, inner);
    document.body.append(outer);
    const fits: string[] = [];
    // The inner subtree is watched first, so the order comes from the document.
    const stops = [
      watchRefits(() => fits.push("inner"), inner),
      watchRefits(() => fits.push("outer"), outer),
    ];
    const settle = async () => {
      await Promise.resolve();
      const taken = [...fits];
      fits.length = 0;
      return taken;
    };
    const stop = () => {
      stops.forEach((removal) => removal());
      outer.remove();
    };
    return { inner, innerText, outer, outerText, settle, stop };
  }

  it("fits outer subtrees first and again after those inside them, once per batch", async () => {
    const { inner, innerText, outerText, settle, stop } = nested();
    innerText.textContent = "Changed";
    inner.append(document.createElement("p"));
    innerText.hidden = true;
    expect(await settle()).toEqual(["outer", "inner", "outer"]);
    outerText.firstChild!.nodeValue = "Text";
    expect(await settle()).toEqual(["outer"]);
    inner.lastChild!.remove();
    expect(await settle()).toEqual(["outer", "inner", "outer"]);
    stop();
  });

  it("fits a subtree shown through an ancestor or added to the document", async () => {
    const { outer, settle, stop } = nested();
    document.body.hidden = true;
    expect(await settle()).toEqual(["outer", "inner", "outer"]);
    document.body.hidden = false;
    await settle();
    const host = document.createElement("div");
    document.body.append(host);
    await settle();
    host.append(outer);
    expect(await settle()).toEqual(["outer", "inner", "outer"]);
    outer.remove();
    expect(await settle()).toEqual([]);
    host.remove();
    stop();
  });

  it("drops the changes its fits make, so a refit never triggers another", async () => {
    const subtree = document.createElement("div");
    document.body.append(subtree);
    let count = 0;
    const stopRefits = watchRefits(() => {
      count += 1;
      subtree.textContent = `Fit ${count}`;
      subtree.hidden = !subtree.hidden;
    }, subtree);
    subtree.append(document.createElement("span"));
    await Promise.resolve();
    await Promise.resolve();
    expect(count).toBe(1);
    stopRefits();
    subtree.append(document.createElement("span"));
    await Promise.resolve();
    expect(count).toBe(1);
    subtree.remove();
  });

  it("fits the subtrees in a root now, in order, with the changes not yet delivered", async () => {
    const { inner, innerText, settle, stop } = nested();
    const other = document.createElement("aside");
    document.body.append(other);
    const others: string[] = [];
    const stopOther = watchRefits(() => others.push("other"), other);
    other.textContent = "Pending";
    refitWithin(inner);
    expect(await settle()).toEqual(["inner"]);
    expect(others).toEqual(["other"]);
    innerText.hidden = true;
    refitWithin(document.body);
    expect(await settle()).toEqual(["outer", "inner", "outer"]);
    expect(others).toEqual(["other", "other"]);
    stopOther();
    other.remove();
    stop();
  });

  it("fits every subtree once in order when the fonts finish loading", async () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    try {
      const { settle, stop } = nested();
      fonts.dispatchEvent(new Event("loadingdone"));
      expect(await settle()).toEqual(["outer", "inner", "outer"]);
      stop();
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });

  it("fits a fonts-only subtree on font loads and refitWithin, never on its changes", async () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    try {
      const { inner, innerText, outer, settle, stop } = nested();
      const map = document.createElement("div");
      outer.append(map);
      const settled: string[] = [];
      const stopMap = watchRefits({ triggers: "fonts" }, () => settled.push("map"), map);
      map.textContent = "Rendered";
      map.hidden = true;
      expect(await settle()).toEqual(["outer"]);
      outer.hidden = true;
      expect(await settle()).toEqual(["outer", "inner", "outer"]);
      outer.hidden = false;
      await settle();
      expect(settled).toEqual([]);
      map.hidden = false;
      await settle();
      fonts.dispatchEvent(new Event("loadingdone"));
      expect(await settle()).toEqual(["outer", "inner", "outer"]);
      expect(settled).toEqual(["map"]);
      innerText.hidden = true;
      refitWithin(outer);
      await settle();
      expect(settled).toEqual(["map", "map"]);
      refitWithin(inner);
      expect(settled).toEqual(["map", "map"]);
      stopMap();
      stop();
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });
});

describe("DomAction types", () => {
  it("keeps a DomAction's size required and readable, and arranges DomActions unchanged", () => {
    const group = createActionGroup(document);
    document.body.append(group.element);
    const [ok, hidden] = ["OK", "Skip"].map((label) => {
      const element = document.createElement("button");
      element.textContent = label;
      group.element.append(element);
      return element;
    });
    hidden!.hidden = true;
    // A consumer's own list: mapped DomActions whose sizes it reads directly.
    const actions: DomAction[] = [ok!, hidden!].map((element) => ({
      element,
      role: element === ok ? "primary" : "secondary",
      size: { height: 48, width: element === ok ? 50 : 40 },
    }));
    const widths: number[] = actions
      .filter(({ element }) => !element.hidden)
      .map(({ size }) => size.width);
    expect(widths).toEqual([50]);
    expectTypeOf<DomAction["size"]>().toEqualTypeOf<ButtonSize>();
    const sizeless: ArrangeAction = { element: hidden!, role: "secondary" };
    // @ts-expect-error A DomAction keeps its size required.
    const missing: DomAction = { element: hidden!, role: "secondary" };
    expect(missing.size).toBeUndefined();
    expect(group.arrange({ width: 200 }, actions).actions).toHaveLength(2);
    expect(group.arrange({ width: 200 }, [actions[0]!, sizeless]).actions).toHaveLength(2);
    group.dispose();
  });
});
