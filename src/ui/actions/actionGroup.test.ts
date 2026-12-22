import { describe, expect, expectTypeOf, it, vi } from "vitest";

import { seededRandom } from "../../random.ts";
import { type Rect, rectsOverlap } from "../../rect.ts";
import {
  ACTION_GAPS,
  type ActionGroupContext,
  type ActionItem,
  allocateActionRowWidths,
  arrangeActionGrid,
  arrangeActions,
  type ArrangeItem,
  type PlacedAction,
  pressedAction,
  rowWidth,
  separatePressAreas,
} from "./actionGroup.ts";
import type { ButtonRole, ButtonSize } from "./buttonLayout.ts";
import { BUTTON_GAP, SMALL_BUTTON_GAP, STACK_BUTTON_GAP } from "./spacing.ts";

const action = (
  key: string,
  role: ButtonRole,
  width: number,
  height = 48,
  extra: Partial<ActionItem<string>> = {},
): ActionItem<string> => ({ key, role, size: { height, width }, ...extra });

function placed<K, T>(arrangement: { actions: readonly unknown[] }, key: K): PlacedAction<K, T> {
  const found = (arrangement.actions as (PlacedAction<K, T> | { hidden: true; key: K })[]).find(
    (entry) => entry.key === key,
  );
  if (found === undefined || found.hidden) {
    throw new Error(`No placed action ${String(key)}`);
  }
  return found;
}

describe("allocateActionRowWidths", () => {
  it("returns no widths for an empty row and fills the room for a single action", () => {
    expect(allocateActionRowWidths({ gap: 12, width: 0 }, [])).toEqual([]);
    expect(allocateActionRowWidths({ gap: 12, width: 8 }, [0])).toEqual([8]);
  });

  it("shares the room equally when minima fit and gives an odd unit to the last action", () => {
    expect(allocateActionRowWidths({ gap: 4, width: 98 }, [30, 12, 20])).toEqual([30, 30, 30]);
    expect(allocateActionRowWidths({ gap: 4, width: 99 }, [30, 12, 20])).toEqual([30, 30, 31]);
  });

  it("keeps larger minima and gives the remainder to later actions among the smallest widths", () => {
    const minima = Object.freeze([10, 45, 20, 5, 32]);
    expect(allocateActionRowWidths({ gap: 3, width: 160 }, minima)).toEqual([23, 45, 24, 24, 32]);
    expect(allocateActionRowWidths({ gap: 3, width: 124 }, minima)).toEqual(minima);
  });

  it("returns undefined when the minima and gaps exceed the available width", () => {
    expect(allocateActionRowWidths({ gap: 3, width: 12 }, [5, 5])).toBeUndefined();
    expect(allocateActionRowWidths({ gap: 13, width: 12 }, [0, 0])).toBeUndefined();
    expect(allocateActionRowWidths({ gap: 0, width: 12 }, [13])).toBeUndefined();
  });

  it("keeps the sum exact at the safe-integer limit and detects minima beyond the available sum", () => {
    const width = Number.MAX_SAFE_INTEGER;
    const half = Math.floor(width / 2);
    expect(allocateActionRowWidths({ gap: 0, width }, [0, 0])).toEqual([half, half + 1]);
    expect(allocateActionRowWidths({ gap: 0, width }, [width, 1])).toBeUndefined();
  });

  it.each([-1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1])(
    "rejects %s as a width, gap or minimum",
    (invalid) => {
      expect(() => allocateActionRowWidths({ gap: 0, width: invalid }, [])).toThrow(RangeError);
      expect(() => allocateActionRowWidths({ gap: invalid, width: 0 }, [])).toThrow(RangeError);
      expect(() => allocateActionRowWidths({ gap: 1, width: 0 }, [1, invalid])).toThrow(RangeError);
    },
  );
});

describe("arrangeActions", () => {
  it("takes the shared gap tokens", () => {
    expect(ACTION_GAPS.standard).toEqual({
      name: "standard",
      row: BUTTON_GAP,
      stack: STACK_BUTTON_GAP,
    });
    expect(ACTION_GAPS.small).toEqual({
      name: "small",
      row: SMALL_BUTTON_GAP,
      stack: SMALL_BUTTON_GAP,
    });
  });

  it("centres a fitting row, the odd unit on the right, secondary left and primary right", () => {
    const result = arrangeActions({ width: 201 }, [
      action("ok", "primary", 50),
      action("back", "secondary", 60),
    ]);
    expect(result.axis).toBe("row");
    expect(result.gap.name).toBe("standard");
    expect(result.group).toEqual({ height: 48, width: 201, x: 0, y: 0 });
    expect(result.actions.map((entry) => entry.key)).toEqual(["ok", "back"]);
    const back = placed(result, "back");
    const ok = placed(result, "ok");
    expect(back.face).toEqual({ height: 48, width: 60, x: 37, y: 0 });
    expect(ok.face).toEqual({ height: 48, width: 50, x: 113, y: 0 });
    expect([back.order, ok.order]).toEqual([0, 1]);
    expect(back.outset).toEqual({ bottom: 12, left: 12, right: 8, top: 12 });
    expect(ok.outset).toEqual({ bottom: 12, left: 8, right: 12, top: 12 });
    expect(back.press).toEqual({ height: 72, width: 80, x: 25, y: -12 });
    expect(back.press.x + back.press.width).toBe(ok.press.x);
  });

  it("centres a sole visible action and ignores hidden ones", () => {
    const result = arrangeActions({ width: 100 }, [
      action("hidden", "secondary", 60, 48, { hidden: true }),
      action("close", "secondary", 40),
    ]);
    expect(result.actions[0]).toEqual({ hidden: true, key: "hidden", role: "secondary" });
    expect(placed(result, "close").face.x).toBe(30);
    expect(placed(result, "close").outset).toEqual({ bottom: 10, left: 10, right: 10, top: 10 });
  });

  it("takes a hidden action without a size, and refuses a shown one without", () => {
    const result = arrangeActions({ width: 100 }, [
      { hidden: true, key: "hidden", role: "secondary" },
      action("close", "secondary", 40),
    ]);
    expect(result.actions[0]).toEqual({ hidden: true, key: "hidden", role: "secondary" });
    expect(placed(result, "close").face.x).toBe(30);
    expect(() =>
      arrangeActions({ width: 100 }, [
        action("open", "secondary", 40),
        { key: "close", role: "secondary" },
      ]),
    ).toThrow(new RangeError("A shown action needs a size, at items[1] (key close)"));
    expect(() =>
      arrangeActions({ width: 100 }, [action("hidden", "secondary", 0.5, 48, { hidden: true })]),
    ).toThrow(
      new RangeError(
        "items[0] (key hidden) size.width must be a whole number of units, at least 0, not 0.5",
      ),
    );
  });

  it("takes a hidden action measured empty as one without a size, and refuses a shown one", () => {
    const items = [action("close", "secondary", 40, 48, { edge: "end" })];
    const empty = action("back", "secondary", 0, 0, { edge: "start", hidden: true });
    const result = arrangeActions({ variant: "footer", width: 100 }, [empty, ...items]);
    expect(result.actions[0]).toEqual({ hidden: true, key: "back", role: "secondary" });
    expect(result.actions.slice(1)).toEqual(
      arrangeActions({ variant: "footer", width: 100 }, items).actions,
    );
    expect(() =>
      arrangeActions({ variant: "footer", width: 100 }, [{ ...empty, hidden: false }, ...items]),
    ).toThrow(RangeError);
  });

  it("centres faces of different heights on the row, the odd unit below", () => {
    const result = arrangeActions({ width: 200 }, [
      action("a", "secondary", 40, 48),
      action("b", "secondary", 40, 35),
    ]);
    expect(result.group.height).toBe(48);
    expect(placed(result, "b").face.y).toBe(6);
  });

  it("stacks a row that does not fit, stretching faces to the widest and the primary last", () => {
    const result = arrangeActions({ width: 100 }, [
      action("ok", "primary", 80),
      action("back", "secondary", 60),
    ]);
    expect(result.axis).toBe("stack");
    expect(result.group).toEqual({ height: 104, width: 100, x: 0, y: 0 });
    expect(placed(result, "back").face).toEqual({ height: 48, width: 80, x: 10, y: 0 });
    expect(placed(result, "ok").face).toEqual({ height: 48, width: 80, x: 10, y: 56 });
    expect(placed(result, "back").outset.bottom).toBe(4);
    expect(placed(result, "ok").outset.top).toBe(4);
    expect(placed(result, "ok").outset.left).toBe(12);
  });

  it("keeps art-locked faces at their size and fills the room when asked", () => {
    const locked = arrangeActions({ width: 100 }, [
      action("back", "secondary", 61, 48, { locked: true }),
      action("ok", "primary", 80),
    ]);
    expect(placed(locked, "back").face).toEqual({ height: 48, width: 61, x: 19, y: 0 });
    const filled = arrangeActions({ stackWidth: "fill", width: 100 }, [
      action("back", "secondary", 60),
      action("ok", "primary", 80),
    ]);
    expect(placed(filled, "ok").face).toEqual({ height: 48, width: 100, x: 0, y: 56 });
  });

  it("forces an axis, and refuses a forced row that does not fit", () => {
    const items = [action("a", "secondary", 40), action("b", "primary", 40)];
    expect(arrangeActions({ axis: "stack", width: 200 }, items).axis).toBe("stack");
    expect(() => arrangeActions({ axis: "row", width: 90 }, items)).toThrow(RangeError);
    expect(() => arrangeActions({ width: 30 }, items)).toThrow(RangeError);
  });

  it("splits an odd named override gap, the odd unit to the later neighbour", () => {
    const gap = { name: "tight-footer", row: 9, stack: 5 };
    const result = arrangeActions({ gap, width: 200 }, [
      action("a", "secondary", 60),
      action("b", "primary", 60),
    ]);
    expect(result.gap).toEqual(gap);
    expect(placed(result, "a").face.x).toBe(35);
    expect(placed(result, "b").face.x).toBe(104);
    expect(placed(result, "a").outset.right).toBe(4);
    expect(placed(result, "b").outset.left).toBe(5);
    const a = placed(result, "a").press;
    expect(a.x + a.width).toBe(placed(result, "b").press.x);
  });

  it("grows small faces to the minimum target before clamping toward neighbours", () => {
    const sole = arrangeActions({ width: 100 }, [action("a", "secondary", 21, 20)]);
    const outset = placed(sole, "a").outset;
    expect(outset).toEqual({ bottom: 14, left: 13, right: 14, top: 14 });
    expect(placed(sole, "a").press.width).toBe(48);
    const pair = arrangeActions({ gap: "small", width: 200 }, [
      action("a", "secondary", 20, 20),
      action("b", "secondary", 20, 20),
    ]);
    expect(placed(pair, "a").outset).toEqual({ bottom: 14, left: 14, right: 12, top: 14 });
    expect(placed(pair, "b").outset.left).toBe(12);
  });

  it("takes a fixed press margin", () => {
    const result = arrangeActions({ press: { margin: 0 }, width: 100 }, [
      action("a", "secondary", 40),
    ]);
    expect(placed(result, "a").press).toEqual(placed(result, "a").face);
  });

  it("pins footer edges with a centred middle slot", () => {
    const result = arrangeActions(
      { middle: { height: 48, width: 80 }, variant: "footer", width: 300 },
      [action("ok", "primary", 70), action("back", "secondary", 60)],
    );
    expect(result.variant).toBe("footer");
    expect(result.axis).toBe("row");
    expect(placed(result, "back").face.x).toBe(0);
    expect(result.middle).toEqual({ height: 48, width: 80, x: 110, y: 0 });
    expect(placed(result, "ok").face.x).toBe(230);
    expect(placed(result, "back").outset.right).toBe(12);
    expect(placed(result, "ok").outset.left).toBe(12);
  });

  it("keeps a lone footer action at its edge beside a middle slot, and centres it without one", () => {
    const pinned = arrangeActions(
      { middle: { height: 48, width: 80 }, variant: "footer", width: 300 },
      [action("back", "secondary", 60)],
    );
    expect(placed(pinned, "back").face.x).toBe(0);
    const sole = arrangeActions({ variant: "footer", width: 300 }, [
      action("back", "secondary", 60, 48, { hidden: true }),
      action("ok", "primary", 70),
    ]);
    expect(placed(sole, "ok").face.x).toBe(115);
    const edges = arrangeActions({ align: "edges", variant: "footer", width: 300 }, [
      action("ok", "primary", 70),
    ]);
    expect(placed(edges, "ok").face.x).toBe(115);
  });

  it("centres two footer actions as a group the row gap apart, the primary on the right", () => {
    const result = arrangeActions({ variant: "footer", width: 301 }, [
      action("ok", "primary", 70),
      action("back", "secondary", 60),
    ]);
    expect(result.axis).toBe("row");
    expect(result.group).toEqual({ height: 48, width: 301, x: 0, y: 0 });
    // 146 wide in 301: 77 before, the odd unit after.
    expect(placed(result, "back").face).toEqual({ height: 48, width: 60, x: 77, y: 0 });
    expect(placed(result, "ok").face).toEqual({ height: 48, width: 70, x: 153, y: 0 });
    expect(placed(result, "back").order).toBe(0);
    expect(placed(result, "ok").order).toBe(1);
    expect(result.actions.map((entry) => entry.key)).toEqual(["ok", "back"]);
    // Press areas clamp to their shares of the gap and keep their full outsets outside it.
    expect(placed(result, "back").outset).toEqual({ bottom: 12, left: 12, right: 8, top: 12 });
    expect(placed(result, "ok").outset).toEqual({ bottom: 12, left: 8, right: 12, top: 12 });
    expect(placed(result, "back").press).toEqual({ height: 72, width: 80, x: 65, y: -12 });
    expect(placed(result, "ok").press).toEqual({ height: 72, width: 90, x: 145, y: -12 });
    expect(pressedAction(result, { x: 144, y: 24 })).toBe("back");
    expect(pressedAction(result, { x: 145, y: 24 })).toBe("ok");
    expect(pressedAction(result, { x: 64, y: 24 })).toBeUndefined();
    // Matches a centred group of the same actions.
    const group = arrangeActions({ width: 301 }, [
      action("ok", "primary", 70),
      action("back", "secondary", 60),
    ]);
    expect(result.actions).toEqual(group.actions);
    const secondaries = arrangeActions({ variant: "footer", width: 300 }, [
      action("a", "secondary", 60),
      action("b", "navigation", 60),
    ]);
    expect(placed(secondaries, "a").face.x).toBe(82);
    expect(placed(secondaries, "b").face.x).toBe(158);
    const hidden = arrangeActions({ variant: "footer", width: 300 }, [
      action("a", "secondary", 60),
      action("b", "secondary", 60, 48, { hidden: true }),
      action("c", "primary", 60),
    ]);
    expect(placed(hidden, "a").face.x).toBe(82);
    expect(placed(hidden, "c").face.x).toBe(158);
  });

  it("pins three footer actions, and two with align edges, at the edges", () => {
    const three = arrangeActions({ variant: "footer", width: 300 }, [
      action("ok", "primary", 70),
      action("back", "secondary", 60),
      action("help", "navigation", 50),
    ]);
    expect(placed(three, "back").face.x).toBe(0);
    expect(placed(three, "help").face.x).toBe(76);
    expect(placed(three, "ok").face.x).toBe(230);
    const edges = arrangeActions({ align: "edges", variant: "footer", width: 300 }, [
      action("ok", "primary", 70),
      action("back", "secondary", 60),
    ]);
    expect(placed(edges, "back").face.x).toBe(0);
    expect(placed(edges, "ok").face.x).toBe(230);
    expect(placed(edges, "back").outset.right).toBe(12);
    expect(placed(edges, "ok").outset.left).toBe(12);
    const secondaries = arrangeActions({ align: "edges", variant: "footer", width: 300 }, [
      action("a", "secondary", 60),
      action("b", "navigation", 60),
    ]);
    expect(placed(secondaries, "b").face.x).toBe(76);
  });

  it("stacks two footer actions that do not fit side by side, as with align edges", () => {
    const items = [action("ok", "primary", 70), action("back", "secondary", 60)];
    // 146 wide does not fit 145.
    for (const align of ["auto", "edges"] as const) {
      const result = arrangeActions({ align, variant: "footer", width: 145 }, items);
      expect(result.axis).toBe("stack");
      expect(placed(result, "back").face).toEqual({ height: 48, width: 70, x: 37, y: 0 });
      expect(placed(result, "ok").face).toEqual({ height: 48, width: 70, x: 37, y: 56 });
    }
    expect(arrangeActions({ variant: "footer", width: 146 }, items).axis).toBe("row");
  });

  describe("footer align centre", () => {
    const centre = (width: number) => ({ align: "centre", variant: "footer", width }) as const;
    const four = [
      action("ok", "primary", 70),
      action("a", "secondary", 40),
      action("b", "navigation", 50),
      action("c", "secondary", 60),
    ];
    const xs = (result: { actions: readonly unknown[] }, keys: readonly string[]) =>
      keys.map((key) => placed(result, key).face.x);

    it("centres three actions as a group the row gap apart, the primary rightmost", () => {
      const result = arrangeActions(centre(300), [
        action("ok", "primary", 70),
        action("back", "secondary", 60),
        action("help", "navigation", 50),
      ]);
      expect(result.axis).toBe("row");
      // 212 wide in 300: 44 either side.
      expect(xs(result, ["back", "help", "ok"])).toEqual([44, 120, 186]);
      expect(["back", "help", "ok"].map((key) => placed(result, key).order)).toEqual([0, 1, 2]);
      expect(placed(result, "back").outset).toEqual({ bottom: 12, left: 12, right: 8, top: 12 });
      expect(placed(result, "ok").outset).toEqual({ bottom: 12, left: 8, right: 12, top: 12 });
    });

    it("centres four actions, secondaries in caller order, as a centred group does", () => {
      const result = arrangeActions(centre(301), four);
      // 268 wide in 301: 16 before, the odd unit after.
      expect(xs(result, ["a", "b", "c", "ok"])).toEqual([16, 72, 138, 214]);
      expect(["a", "b", "c", "ok"].map((key) => placed(result, key).order)).toEqual([0, 1, 2, 3]);
      expect(result.actions).toEqual(arrangeActions({ width: 301 }, four).actions);
    });

    it("stacks a row that does not fit", () => {
      expect(arrangeActions(centre(268), four).axis).toBe("row");
      const result = arrangeActions(centre(267), four);
      expect(result.axis).toBe("stack");
      expect(placed(result, "a").face).toEqual({ height: 48, width: 70, x: 98, y: 0 });
      expect(placed(result, "ok").face).toEqual({ height: 48, width: 70, x: 98, y: 168 });
    });

    it("refuses a middle slot or a visible action edge", () => {
      expect(() =>
        arrangeActions({ ...centre(400), middle: { height: 48, width: 80 } }, four),
      ).toThrow(/centred footer takes no middle slot or action edges/);
      expect(() =>
        arrangeActions(centre(400), [
          ...four,
          action("next", "secondary", 60, 48, { edge: "end" }),
        ]),
      ).toThrow(/centred footer takes no middle slot or action edges/);
    });

    it("ignores the edge of a hidden action", () => {
      const result = arrangeActions(centre(301), [
        action("next", "secondary", 60, 48, { edge: "end", hidden: true }),
        ...four,
      ]);
      expect(result.actions.slice(1)).toEqual(arrangeActions(centre(301), four).actions);
    });
  });

  it("stacks a footer that does not fit, middle slot first and the primary last", () => {
    const result = arrangeActions(
      { middle: { height: 48, width: 80 }, variant: "footer", width: 150 },
      [action("ok", "primary", 70), action("back", "secondary", 60)],
    );
    expect(result.axis).toBe("stack");
    expect(result.middle).toEqual({ height: 48, width: 80, x: 35, y: 0 });
    expect(placed(result, "back").face).toEqual({ height: 48, width: 70, x: 40, y: 56 });
    expect(placed(result, "ok").face).toEqual({ height: 48, width: 70, x: 40, y: 112 });
    expect(placed(result, "back").outset.top).toBe(4);
    expect(result.group.height).toBe(160);
  });

  describe("footer edges", () => {
    const footer = (width: number, extra: Partial<ActionGroupContext<string>> = {}) =>
      ({ variant: "footer", width, ...extra }) as const;
    const edged = (key: string, role: ButtonRole, width: number, edge: "end" | "start") =>
      action(key, role, width, 48, { edge });
    const xs = (result: { actions: readonly unknown[] }, keys: readonly string[]) =>
      keys.map((key) => placed(result, key).face.x);
    const orders = (result: { actions: readonly unknown[] }, keys: readonly string[]) =>
      keys.map((key) => placed(result, key).order);

    it("puts a sole start action at the left edge and a sole end action at the right", () => {
      for (const align of ["auto", "edges"] as const) {
        const previous = arrangeActions(footer(300, { align }), [
          edged("previous", "secondary", 60, "start"),
        ]);
        expect(previous.axis).toBe("row");
        expect(placed(previous, "previous").face).toEqual({ height: 48, width: 60, x: 0, y: 0 });
        expect(placed(previous, "previous").outset).toEqual({
          bottom: 12,
          left: 12,
          right: 12,
          top: 12,
        });
        const next = arrangeActions(footer(300, { align }), [
          edged("next", "secondary", 60, "end"),
        ]);
        expect(placed(next, "next").face).toEqual({ height: 48, width: 60, x: 240, y: 0 });
      }
    });

    it("pins Previous and Next at the edges at any align and caller order", () => {
      for (const align of ["auto", "edges"] as const) {
        const result = arrangeActions(footer(300, { align }), [
          edged("next", "secondary", 60, "end"),
          edged("previous", "secondary", 60, "start"),
        ]);
        expect(xs(result, ["previous", "next"])).toEqual([0, 240]);
        expect(orders(result, ["previous", "next"])).toEqual([0, 1]);
        expect(result.actions.map((entry) => entry.key)).toEqual(["next", "previous"]);
        expect(placed(result, "previous").outset.right).toBe(12);
        expect(placed(result, "next").outset.left).toBe(12);
      }
    });

    it("pins edges whatever the role: a primary Next at the end, a primary at the start", () => {
      const primaryNext = arrangeActions(footer(300), [
        edged("previous", "secondary", 60, "start"),
        edged("next", "primary", 70, "end"),
      ]);
      expect(xs(primaryNext, ["previous", "next"])).toEqual([0, 230]);
      const primaryStart = arrangeActions(footer(300), [
        action("back", "secondary", 60),
        edged("ok", "primary", 70, "start"),
      ]);
      // The unedged secondary follows the start action from the left.
      expect(xs(primaryStart, ["ok", "back"])).toEqual([0, 86]);
      expect(orders(primaryStart, ["ok", "back"])).toEqual([0, 1]);
    });

    it("places unedged secondaries after start actions and an unedged primary before end ones", () => {
      const result = arrangeActions(footer(400), [
        edged("next", "secondary", 60, "end"),
        action("ok", "primary", 70),
        action("help", "navigation", 50),
        edged("previous", "secondary", 60, "start"),
      ]);
      expect(xs(result, ["previous", "help", "ok", "next"])).toEqual([0, 76, 254, 340]);
      expect(orders(result, ["previous", "help", "ok", "next"])).toEqual([0, 1, 2, 3]);
      // Press areas clamp to their shares of each gap and keep their margin across wide spaces.
      expect(placed(result, "previous").outset.right).toBe(8);
      expect(placed(result, "help").outset).toMatchObject({ left: 8, right: 12 });
      expect(placed(result, "ok").outset).toMatchObject({ left: 12, right: 8 });
      expect(placed(result, "next").outset.left).toBe(8);
      expect(pressedAction(result, { x: 67, y: 24 })).toBe("previous");
      expect(pressedAction(result, { x: 68, y: 24 })).toBe("help");
      expect(pressedAction(result, { x: 137, y: 24 })).toBe("help");
      expect(pressedAction(result, { x: 138, y: 24 })).toBeUndefined();
      expect(pressedAction(result, { x: 331, y: 24 })).toBe("ok");
      expect(pressedAction(result, { x: 332, y: 24 })).toBe("next");
    });

    it("runs several start actions from the left and several end actions to the right", () => {
      const result = arrangeActions(footer(400), [
        edged("c", "secondary", 50, "end"),
        edged("a", "secondary", 50, "start"),
        edged("d", "secondary", 50, "end"),
        edged("b", "secondary", 50, "start"),
      ]);
      expect(xs(result, ["a", "b", "c", "d"])).toEqual([0, 66, 284, 350]);
      expect(orders(result, ["a", "b", "c", "d"])).toEqual([0, 1, 2, 3]);
    });

    it("centres a middle slot between edge actions, clamping press areas toward it", () => {
      const result = arrangeActions(footer(240, { middle: { height: 48, width: 80 } }), [
        edged("next", "secondary", 60, "end"),
        edged("previous", "secondary", 60, "start"),
      ]);
      expect(result.axis).toBe("row");
      expect(result.middle).toEqual({ height: 48, width: 80, x: 80, y: 0 });
      expect(xs(result, ["previous", "next"])).toEqual([0, 180]);
      expect(placed(result, "previous").outset.right).toBe(10);
      expect(placed(result, "next").outset.left).toBe(10);
      expect(pressedAction(result, { x: 69, y: 24 })).toBe("previous");
      expect(pressedAction(result, { x: 70, y: 24 })).toBeUndefined();
      expect(pressedAction(result, { x: 170, y: 24 })).toBe("next");
      // A lone end action beside the middle slot stays at the right edge.
      const lone = arrangeActions(footer(240, { middle: { height: 48, width: 80 } }), [
        edged("next", "secondary", 60, "end"),
      ]);
      expect(xs(lone, ["next"])).toEqual([180]);
    });

    it("stacks a footer that does not fit: middle slot, start, secondary, primary, end", () => {
      const result = arrangeActions(footer(150, { middle: { height: 48, width: 80 } }), [
        edged("next", "secondary", 70, "end"),
        action("ok", "primary", 60),
        edged("previous", "secondary", 60, "start"),
        action("help", "secondary", 50),
      ]);
      expect(result.axis).toBe("stack");
      expect(result.middle).toEqual({ height: 48, width: 80, x: 35, y: 0 });
      const ys = ["previous", "help", "ok", "next"].map((key) => placed(result, key).face.y);
      expect(ys).toEqual([56, 112, 168, 224]);
      expect(orders(result, ["previous", "help", "ok", "next"])).toEqual([0, 1, 2, 3]);
      expect(placed(result, "previous").face).toEqual({ height: 48, width: 70, x: 40, y: 56 });
      expect(placed(result, "previous").outset).toMatchObject({ bottom: 4, top: 4 });
      expect(result.group.height).toBe(272);
      expect(pressedAction(result, { x: 75, y: 107 })).toBe("previous");
      expect(pressedAction(result, { x: 75, y: 108 })).toBe("help");
      // Without a middle slot the start action is on top and the end action at the bottom.
      const pair = arrangeActions(footer(100), [
        edged("next", "secondary", 60, "end"),
        edged("previous", "secondary", 60, "start"),
        action("ok", "primary", 40),
      ]);
      expect(pair.axis).toBe("stack");
      expect(["previous", "ok", "next"].map((key) => placed(pair, key).face.y)).toEqual([
        0, 56, 112,
      ]);
    });

    it("ignores the edge of a hidden action, keeping the footer as without one", () => {
      const items = [
        edged("previous", "secondary", 60, "start"),
        action("ok", "primary", 70),
        action("back", "secondary", 60),
      ];
      const hidden = arrangeActions(footer(300), [
        { ...items[0]!, hidden: true },
        ...items.slice(1),
      ]);
      expect(xs(hidden, ["back", "ok"])).toEqual([77, 153]);
      expect(hidden.actions.slice(1)).toEqual(arrangeActions(footer(300), items.slice(1)).actions);
    });

    it("keeps faces in the room, the row gap apart and press areas apart when generated", () => {
      const random = seededRandom(102);
      const int = (least: number, most: number) =>
        least + Math.floor(random() * (most - least + 1));
      const edges = [undefined, "start", "end"] as const;
      let rows = 0;
      for (let run = 0; run < 300; run += 1) {
        const count = int(1, 5);
        const primary = int(-1, count - 1);
        const items = Array.from({ length: count }, (_, index) => {
          const edge = edges[int(0, 2)];
          return action(`k${index}`, index === primary ? "primary" : "secondary", int(1, 90), 48, {
            ...(edge === undefined ? {} : { edge }),
            hidden: random() < 0.2,
          });
        });
        const gap = { name: "generated", row: int(0, 30), stack: int(0, 30) };
        const width = int(0, 400);
        const middle = random() < 0.5 ? { height: 48, width: int(1, 80) } : undefined;
        let result;
        try {
          result = arrangeActions(
            footer(width, { gap, ...(middle === undefined ? {} : { middle }) }),
            items,
          );
        } catch (error) {
          expect(error).toBeInstanceOf(RangeError);
          continue;
        }
        const shown = (result.actions.filter((entry) => !entry.hidden) as PlacedAction<string>[])
          .slice()
          .sort((a, b) => a.order - b.order);
        const visible = items.filter((item) => item.hidden !== true);
        const along = result.axis === "row" ? "x" : "y";
        const length = result.axis === "row" ? "width" : "height";
        for (const [index, entry] of shown.entries()) {
          expect(entry.face.x).toBeGreaterThanOrEqual(0);
          expect(entry.face.x + entry.face.width).toBeLessThanOrEqual(width);
          const later = shown[index + 1];
          if (later !== undefined) {
            expect(
              later.face[along] - (entry.face[along] + entry.face[length]),
            ).toBeGreaterThanOrEqual(result.axis === "row" ? gap.row : gap.stack);
            expect(rectsOverlap(entry.press, later.press)).toBe(false);
          }
        }
        const edgeOf = (key: string) => visible.find((item) => item.key === key)!.edge;
        const rank = (key: string) => {
          const edge = edgeOf(key);
          return edge === "start" ? 0 : edge === "end" ? 2 : 1;
        };
        expect(shown.map(({ key }) => rank(key))).toEqual(
          shown.map(({ key }) => rank(key)).sort((a, b) => a - b),
        );
        if (result.axis === "row" && visible.some((item) => item.edge !== undefined)) {
          rows += 1;
          const first = shown.find(({ key }) => edgeOf(key) === "start");
          const last = [...shown].reverse().find(({ key }) => edgeOf(key) === "end");
          if (first !== undefined) {
            expect(first.face.x).toBe(0);
          }
          if (last !== undefined) {
            expect(last.face.x + last.face.width).toBe(width);
          }
        }
      }
      expect(rows).toBeGreaterThan(50);
    });
  });

  it("projects edges through the game's hook and places text from the projected face", () => {
    const placeText = vi.fn((face: Rect) => face.x + 1);
    const project = { x: (edge: number) => Math.round(edge * 1.5), y: (edge: number) => edge * 2 };
    const result = arrangeActions({ origin: { x: 4, y: 10 }, placeText, project, width: 201 }, [
      action("a", "secondary", 60),
      action("b", "primary", 50),
    ]);
    const a = placed<string, number>(result, "a");
    const b = placed<string, number>(result, "b");
    expect(a.face).toEqual({ height: 96, width: 90, x: 62, y: 20 });
    expect(a.press.x + a.press.width).toBe(b.press.x);
    expect(a.outset.right).toBe(b.face.x - (a.face.x + a.face.width) - b.outset.left);
    expect(result.group).toEqual({ height: 96, width: 302, x: 6, y: 20 });
    expect(a.text).toBe(63);
    expect(placeText).toHaveBeenCalledWith(a.face, expect.objectContaining({ key: "a" }));
    expect(() =>
      arrangeActions({ project: { x: (edge) => edge * 1.5, y: (edge) => edge }, width: 201 }, [
        action("a", "secondary", 61),
      ]),
    ).toThrow(RangeError);
    expect(() =>
      arrangeActions({ project: { x: (edge) => -edge, y: (edge) => edge }, width: 200 }, [
        action("a", "secondary", 60),
      ]),
    ).toThrow(RangeError);
  });

  it.each<[string, ActionGroupContext<string>, ActionItem<string>[]]>([
    ["a fractional width", { width: 100.5 }, [action("a", "secondary", 40)]],
    ["a fractional face", { width: 100 }, [action("a", "secondary", 40.5)]],
    ["an empty face", { width: 100 }, [action("a", "secondary", 0)]],
    ["two primaries", { width: 300 }, [action("a", "primary", 40), action("b", "primary", 40)]],
    ["duplicate keys", { width: 300 }, [action("a", "secondary", 40), action("a", "primary", 40)]],
    ["an unknown gap", { gap: "wide" as "small", width: 100 }, []],
    ["a reserved override name", { gap: { name: "standard", row: 8, stack: 8 }, width: 100 }, []],
    ["an unnamed override", { gap: { name: " ", row: 8, stack: 8 }, width: 100 }, []],
    ["a fractional gap", { gap: { name: "x", row: 8.5, stack: 8 }, width: 100 }, []],
    ["a middle slot outside a footer", { middle: { height: 1, width: 1 }, width: 100 }, []],
    ["an align outside a footer", { align: "edges", width: 100 }, []],
    ["an auto align outside a footer", { align: "auto", variant: "group", width: 100 }, []],
    ["an unknown align", { align: "center" as "auto", variant: "footer", width: 100 }, []],
    ["a centre align outside a footer", { align: "centre", width: 100 }, []],
    ["a fractional press margin", { press: { margin: 1.5 }, width: 100 }, []],
    ["an unknown role", { width: 100 }, [action("a", "other" as ButtonRole, 40)]],
    [
      "an edge outside a footer",
      { width: 100 },
      [action("a", "secondary", 40, 48, { edge: "start" })],
    ],
    [
      "a hidden action's edge outside a footer",
      { width: 100 },
      [action("a", "secondary", 40, 48, { edge: "end", hidden: true })],
    ],
    [
      "an unknown edge",
      { variant: "footer", width: 100 },
      [action("a", "secondary", 40, 48, { edge: "left" as "start" })],
    ],
  ])("refuses %s", (_name, context, items) => {
    expect(() => arrangeActions(context, items)).toThrow(RangeError);
  });

  it("allows two primaries while only one is visible", () => {
    const result = arrangeActions({ width: 300 }, [
      action("a", "primary", 40, 48, { hidden: true }),
      action("b", "primary", 40),
    ]);
    expect(placed(result, "b").face.x).toBe(130);
  });

  it("never overlaps press areas, faces or gaps across generated groups", () => {
    const random = seededRandom(54);
    const int = (least: number, most: number) => least + Math.floor(random() * (most - least + 1));
    let checked = 0;
    for (let run = 0; run < 400; run += 1) {
      const count = int(0, 5);
      const primary = int(-1, count - 1);
      const items = Array.from({ length: count }, (_, index) =>
        action(`k${index}`, index === primary ? "primary" : "secondary", int(1, 90), int(1, 60), {
          hidden: random() < 0.2,
          locked: random() < 0.3,
        }),
      );
      const gap = { name: "generated", row: int(0, 30), stack: int(0, 30) };
      const variant = random() < 0.5 ? "group" : "footer";
      const context: ActionGroupContext<string> = {
        ...(variant === "footer" && random() < 0.5 ? { align: "edges" } : {}),
        gap,
        stackWidth: random() < 0.5 ? "content" : "fill",
        variant,
        width: int(0, 400),
        ...(variant === "footer" && random() < 0.5
          ? { middle: { height: int(1, 48), width: int(1, 80) } }
          : {}),
      };
      let result;
      try {
        result = arrangeActions(context, items);
      } catch (error) {
        expect(error).toBeInstanceOf(RangeError);
        continue;
      }
      checked += 1;
      const shown = result.actions.filter((entry) => !entry.hidden) as PlacedAction<string>[];
      const faces = [
        ...shown.map((entry) => entry.face),
        ...(result.middle ? [result.middle] : []),
      ];
      for (const rect of [...faces, ...shown.map((entry) => entry.press)]) {
        for (const value of Object.values(rect)) {
          expect(Number.isInteger(value)).toBe(true);
        }
      }
      for (const face of faces) {
        expect(face.x).toBeGreaterThanOrEqual(0);
        expect(face.x + face.width).toBeLessThanOrEqual(context.width);
      }
      for (const [i, a] of shown.entries()) {
        for (const other of faces) {
          if (other !== a.face) {
            expect(rectsOverlap(a.press, other)).toBe(false);
          }
        }
        for (const b of shown.slice(i + 1)) {
          expect(rectsOverlap(a.press, b.press)).toBe(false);
          const along = result.axis === "row" ? "x" : "y";
          const length = result.axis === "row" ? "width" : "height";
          const [first, second] = a.order < b.order ? [a.face, b.face] : [b.face, a.face];
          expect(second[along] - (first[along] + first[length])).toBeGreaterThanOrEqual(
            result.axis === "row" ? gap.row : gap.stack,
          );
        }
      }
      const primaryAction = shown.find((entry) => entry.role === "primary");
      if (primaryAction !== undefined) {
        expect(primaryAction.order).toBe(shown.length - 1);
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  describe("nearest press overlap", () => {
    // Archie's top bar: 20 unit faces the small gap apart, each grown to the 48 unit minimum.
    const discs = (keys: readonly string[], width = 20) =>
      keys.map((key) => action(key, "secondary", width, 20));

    it("keeps each full minimum press, overlapping its neighbours", () => {
      const result = arrangeActions({ gap: "small", pressOverlap: "nearest", width: 108 }, [
        ...discs(["a", "b", "c"]),
      ]);
      expect(result.pressOverlap).toBe("nearest");
      const [a, b, c] = ["a", "b", "c"].map((key) => placed(result, key));
      expect([a!.face.x, b!.face.x, c!.face.x]).toEqual([0, 44, 88]);
      for (const entry of [a!, b!, c!]) {
        expect(entry.press.width).toBe(48);
        expect(entry.press.height).toBe(48);
      }
      expect(a!.press).toEqual({ height: 48, width: 48, x: -14, y: -14 });
      expect(rectsOverlap(a!.press, b!.press)).toBe(true);
      // The drawn outsets cut at the centres' midpoint, so DOM hit testing routes as pressedAction.
      expect(a!.outset).toEqual({ bottom: 14, left: 14, right: 12, top: 14 });
      expect(b!.outset).toEqual({ bottom: 14, left: 12, right: 12, top: 14 });
      expect(c!.outset).toEqual({ bottom: 14, left: 12, right: 14, top: 14 });
    });

    it("clamps by default, and refuses an unknown overlap", () => {
      const result = arrangeActions({ gap: "small", width: 108 }, discs(["a", "b"]));
      expect(result.pressOverlap).toBe("clamp");
      expect(placed(result, "a").press.width).toBe(46);
      expect(rectsOverlap(placed(result, "a").press, placed(result, "b").press)).toBe(false);
      expect(() =>
        arrangeActions(
          { pressOverlap: "share" as unknown as "nearest", width: 108 },
          discs(["a", "b"]),
        ),
      ).toThrow(RangeError);
    });

    it("routes a press to the nearest face centre, the earlier action on a tie", () => {
      // Faces at 0..20 and 45..65: centres 10 and 55, midpoint 32.5.
      const result = arrangeActions(
        { gap: { name: "odd", row: 25, stack: 25 }, pressOverlap: "nearest", width: 65 },
        discs(["a", "b"]),
      );
      expect(pressedAction(result, { x: 32, y: 10 })).toBe("a");
      expect(pressedAction(result, { x: 32.5, y: 10 })).toBe("a");
      expect(pressedAction(result, { x: 32.6, y: 10 })).toBe("b");
      expect(pressedAction(result, { x: -14, y: 10 })).toBe("a");
      expect(pressedAction(result, { x: -15, y: 10 })).toBeUndefined();
      // The unit cell 32 (its centre on the tie) is the earlier action's, cell 33 the later's.
      expect(placed(result, "a").outset.right).toBe(13);
      expect(placed(result, "b").outset.left).toBe(12);
      expect(pressedAction(result, { x: 33.5, y: 10 })).toBe("b");
    });

    it("routes unequal faces by their centres, not the gap's midpoint", () => {
      // Faces at 0..28 and 52..62: centres 14 and 57, so the cut is at 36, not the gap's 40.
      const result = arrangeActions({ gap: "small", pressOverlap: "nearest", width: 62 }, [
        action("wide", "secondary", 28, 20),
        action("dot", "secondary", 10, 20),
      ]);
      const wide = placed(result, "wide");
      const dot = placed(result, "dot");
      expect(wide.outset.right).toBe(8);
      expect(dot.outset.left).toBe(16);
      expect(wide.press).toEqual({ height: 48, width: 48, x: -10, y: -14 });
      expect(dot.press).toEqual({ height: 48, width: 48, x: 33, y: -14 });
      expect(pressedAction(result, { x: 35.4, y: 10 })).toBe("wide");
      expect(pressedAction(result, { x: 35.5, y: 10 })).toBe("wide");
      expect(pressedAction(result, { x: 35.6, y: 10 })).toBe("dot");
    });

    it("holds the cut to the later face's start where the centres' midpoint lies past it", () => {
      // Faces at 0..4 and 28..128: centres 2 and 78, midpoint 40, past the later face's start.
      const result = arrangeActions({ gap: "small", pressOverlap: "nearest", width: 128 }, [
        action("dot", "secondary", 4, 20),
        action("wide", "secondary", 100, 20),
      ]);
      expect(placed(result, "dot").outset.right).toBe(22);
      expect(placed(result, "wide").outset.left).toBe(0);
    });

    it("routes along a stack, and clamps toward a footer's middle slot", () => {
      const stack = arrangeActions(
        { axis: "stack", gap: "small", pressOverlap: "nearest", width: 20 },
        discs(["a", "b"]),
      );
      expect(placed(stack, "a").outset.bottom).toBe(12);
      expect(placed(stack, "b").press.height).toBe(48);
      expect(pressedAction(stack, { x: 10, y: 31.5 })).toBe("a");
      expect(pressedAction(stack, { x: 10, y: 32.5 })).toBe("b");
      const footer = arrangeActions(
        {
          middle: { height: 20, width: 20 },
          pressOverlap: "nearest",
          variant: "footer",
          width: 100,
        },
        [action("back", "secondary", 20, 20), action("ok", "primary", 20, 20)],
      );
      expect(footer.middle).toEqual({ height: 20, width: 20, x: 40, y: 0 });
      expect(placed(footer, "back").outset.right).toBe(10);
      expect(placed(footer, "back").press.width).toBe(48);
      expect(placed(footer, "ok").outset.left).toBe(10);
    });

    it("skips hidden actions and projects the full press", () => {
      const result = arrangeActions(
        {
          gap: "small",
          pressOverlap: "nearest",
          project: { x: (edge) => edge * 2, y: (edge) => edge * 2 },
          width: 64,
        },
        [...discs(["a"]), action("gone", "secondary", 20, 20, { hidden: true }), ...discs(["b"])],
      );
      expect(placed(result, "a").press).toEqual({ height: 96, width: 96, x: -28, y: -28 });
      expect(placed(result, "a").outset.right).toBe(24);
      expect(pressedAction(result, { x: 63, y: 20 })).toBe("a");
      expect(pressedAction(result, { x: 65, y: 20 })).toBe("b");
    });
  });
});

describe("arrangeActionGrid", () => {
  it("fills a measured two-button row while keeping its lone primary centred", () => {
    const items = [
      action("settings", "secondary", 260),
      action("back", "secondary", 160),
      action("resume", "primary", 116),
    ];
    const context = { cellWidth: "row-fill", columns: 2, width: 468 } as const;
    const mixed = arrangeActionGrid(context, items);
    expect(mixed.columns).toBe(2);
    expect(placed(mixed, "settings").face).toMatchObject({ width: 260, x: 0 });
    expect(placed(mixed, "back").face).toMatchObject({ width: 192, x: 276 });
    expect(placed(mixed, "resume").face).toMatchObject({ width: 116, x: 176 });
    const equal = arrangeActionGrid(context, [
      action("settings", "secondary", 160),
      ...items.slice(1),
    ]);
    expect(placed(equal, "settings").face).toMatchObject({ width: 226, x: 0 });
    expect(placed(equal, "back").face).toMatchObject({ width: 226, x: 242 });
    expect(arrangeActionGrid({ ...context, width: 400 }, items).columns).toBe(1);
  });

  // Pause's five actions in two columns of the card's content: the primary alone and centred.
  const pause = [
    action("achievements", "secondary", 120),
    action("resume", "primary", 103, 48, { locked: true }),
    action("settings", "secondary", 90),
    action("cheats", "secondary", 80),
    action("home", "secondary", 140),
  ];

  it("fills rows of equal cells in visual order, a short last row centred", () => {
    const grid = arrangeActionGrid({ cellWidth: "fill", columns: 2, width: 468 }, pause);
    expect([grid.axis, grid.columns, grid.rows]).toEqual(["grid", 2, 3]);
    expect(grid.group).toEqual({ height: 160, width: 468, x: 0, y: 0 });
    expect(grid.actions.map((entry) => entry.key)).toEqual(pause.map((item) => item.key));
    const faces = ["achievements", "settings", "cheats", "home", "resume"].map(
      (key) => placed(grid, key).face,
    );
    expect(faces).toEqual([
      { height: 48, width: 226, x: 0, y: 0 },
      { height: 48, width: 226, x: 242, y: 0 },
      { height: 48, width: 226, x: 0, y: 56 },
      { height: 48, width: 226, x: 242, y: 56 },
      { height: 48, width: 103, x: 182, y: 112 },
    ]);
    expect(placed(grid, "resume").order).toBe(4);
  });

  it("clamps press areas toward neighbours along and between rows, so none overlap", () => {
    const grid = arrangeActionGrid({ cellWidth: "fill", columns: 2, width: 468 }, pause);
    expect(placed(grid, "achievements").outset).toEqual({ bottom: 4, left: 12, right: 8, top: 12 });
    expect(placed(grid, "home").outset).toEqual({ bottom: 4, left: 8, right: 12, top: 4 });
    expect(placed(grid, "resume").outset).toEqual({ bottom: 12, left: 12, right: 12, top: 4 });
    const presses = grid.actions.flatMap((entry) => (entry.hidden ? [] : [entry.press]));
    for (const [index, a] of presses.entries()) {
      for (const b of presses.slice(index + 1)) {
        expect(rectsOverlap(a, b)).toBe(false);
      }
    }
    expect(pressedAction(grid, { x: 230, y: 50 })).toBe("achievements");
  });

  it("takes the widest face as the cell and fewer columns when they do not fit", () => {
    const items = [action("a", "secondary", 60), action("b", "secondary", 90)];
    const two = arrangeActionGrid({ columns: 2, width: 200 }, items);
    expect([two.columns, placed(two, "a").face, placed(two, "b").face]).toEqual([
      2,
      { height: 48, width: 90, x: 2, y: 0 },
      { height: 48, width: 90, x: 108, y: 0 },
    ]);
    const one = arrangeActionGrid({ columns: 2, width: 150 }, items);
    expect([one.columns, one.rows, placed(one, "b").face]).toEqual([
      1,
      2,
      { height: 48, width: 90, x: 30, y: 56 },
    ]);
    expect(() => arrangeActionGrid({ columns: 2, width: 80 }, items)).toThrow(RangeError);
  });

  it("centres a sole action and leaves hidden ones out", () => {
    const grid = arrangeActionGrid({ columns: 3, width: 101 }, [
      action("gone", "secondary", 40, 48, { hidden: true }),
      action("back", "secondary", 40),
    ]);
    expect(grid.actions[0]).toEqual({ hidden: true, key: "gone", role: "secondary" });
    expect([grid.columns, placed(grid, "back").face.x]).toEqual([1, 30]);
  });

  it("keeps full press areas with nearest overlap and draws each cut at the nearer face", () => {
    // Two 24 faces 8 apart grow to the 48 target: full areas overlap across the gap.
    const items = [action("a", "secondary", 24, 24), action("b", "secondary", 24, 24)];
    const grid = arrangeActionGrid(
      { columns: 2, gap: { name: "tight", row: 8, stack: 8 }, pressOverlap: "nearest", width: 56 },
      items,
    );
    const [a, b] = [placed(grid, "a"), placed(grid, "b")];
    expect(a.press.x + a.press.width).toBeGreaterThan(b.press.x);
    expect([a.outset.right, b.outset.left]).toEqual([4, 4]);
    expect(pressedAction(grid, { x: 27.5, y: 10 })).toBe("a");
    expect(pressedAction(grid, { x: 28.5, y: 10 })).toBe("b");
  });

  it("places at an origin through the projection, on whole numbers", () => {
    const grid = arrangeActionGrid(
      {
        columns: 2,
        origin: { x: 10, y: 5 },
        project: { x: (edge) => edge * 2, y: (edge) => edge * 3 },
        width: 200,
      },
      [action("a", "secondary", 90), action("b", "secondary", 90)],
    );
    expect(placed(grid, "b").face).toEqual({ height: 144, width: 180, x: 236, y: 15 });
  });

  it.each([
    { columns: 0, width: 100 },
    { columns: 1.5, width: 100 },
    { cellWidth: "auto" as "fill", columns: 2, width: 100 },
    { columns: 2, pressOverlap: "both" as "clamp", width: 100 },
  ])("refuses %o", (context) => {
    expect(() => arrangeActionGrid(context, [action("a", "secondary", 40)])).toThrow(RangeError);
  });

  it("refuses an action with an edge, visible or hidden", () => {
    for (const hidden of [false, true]) {
      expect(() =>
        arrangeActionGrid({ columns: 2, width: 200 }, [
          action("a", "secondary", 40, 48, { edge: "start", hidden }),
        ]),
      ).toThrow(RangeError);
    }
  });
});

describe("separatePressAreas", () => {
  const sole = (key: string, y: number) =>
    arrangeActions({ origin: { x: 0, y }, width: 100 }, [action(key, "secondary", 60)]);

  it("gives two stacked groups each its share of the space between their faces", () => {
    const [upper, lower] = separatePressAreas([sole("upper", 0), sole("lower", 61)]);
    expect(placed(upper, "upper").outset.bottom).toBe(6);
    expect(placed(lower, "lower").outset.top).toBe(7);
    expect(placed(upper, "upper").press.y + placed(upper, "upper").press.height).toBe(
      placed(lower, "lower").press.y,
    );
    expect(placed(upper, "upper").outset.left).toBe(12);
  });

  it("clamps a group toward a box that is its own press target, which keeps its area", () => {
    const row = { height: 48, width: 100, x: 0, y: 56 };
    const [group, box] = separatePressAreas([sole("unlock", 0), row]);
    expect(placed(group, "unlock").outset.bottom).toBe(4);
    expect(box).toBe(row);
  });

  it("does not depend on the members' order", () => {
    const [lower, upper] = separatePressAreas([sole("lower", 61), sole("upper", 0)]);
    expect([placed(upper, "upper").outset.bottom, placed(lower, "lower").outset.top]).toEqual([
      6, 7,
    ]);
  });

  it("separates diagonal neighbours along the axis with more space", () => {
    const left = arrangeActions({ press: { margin: 20 }, width: 60 }, [
      action("left", "secondary", 60),
    ]);
    const right = arrangeActions({ origin: { x: 70, y: 52 }, press: { margin: 20 }, width: 60 }, [
      action("right", "secondary", 60),
    ]);
    const [a, b] = separatePressAreas([left, right]);
    expect([placed(a, "left").outset.right, placed(a, "left").outset.bottom]).toEqual([5, 20]);
    expect(rectsOverlap(placed(a, "left").press, placed(b, "right").press)).toBe(false);
  });

  it("keeps each group's own clamping and nearest routing", () => {
    // Faces small enough that each press area reaches past its drawn cut.
    const pair = arrangeActions({ gap: "small", pressOverlap: "nearest", width: 64 }, [
      action("a", "secondary", 20, 20),
      action("b", "secondary", 20, 20),
    ]);
    expect(placed(pair, "a").press.width).toBeGreaterThan(20 + 14 + placed(pair, "a").outset.right);
    const [same] = separatePressAreas([pair]);
    expect(same).toEqual(pair);
  });

  it("leaves faces of two members that overlap as they are", () => {
    const members = [sole("a", 0), sole("b", 40)] as const;
    expect(separatePressAreas(members)).toEqual(members);
  });
});

describe("rowWidth", () => {
  it("adds the faces and the row gap between each pair", () => {
    expect(rowWidth(undefined, [50, 60, 70])).toBe(180 + 2 * BUTTON_GAP);
    expect(rowWidth("small", [50, 60])).toBe(110 + SMALL_BUTTON_GAP);
    expect(rowWidth({ name: "tight", row: 4, stack: 2 }, [50, 60])).toBe(114);
    expect(rowWidth("standard", [50])).toBe(50);
    expect(rowWidth("standard", [])).toBe(0);
  });

  it("refuses an unknown gap or a fractional width", () => {
    expect(() => rowWidth("wide" as "small", [50])).toThrow(RangeError);
    expect(() => rowWidth(undefined, [50.5])).toThrow(RangeError);
  });
});

describe("ActionItem types", () => {
  it("keeps an ActionItem's size required, and arranges ActionItems unchanged", () => {
    const items: ActionItem<string>[] = [
      action("ok", "primary", 50),
      action("skip", "secondary", 40),
    ];
    const widths: number[] = items.map(({ size }) => size.width);
    expect(widths).toEqual([50, 40]);
    expectTypeOf<ActionItem<string>["size"]>().toEqualTypeOf<ButtonSize>();
    const sizeless: ArrangeItem<string> = { hidden: true, key: "later", role: "secondary" };
    // @ts-expect-error An ActionItem keeps its size required.
    const missing: ActionItem<string> = { key: "later", role: "secondary" };
    expect(missing.size).toBeUndefined();
    expect(arrangeActions({ width: 200 }, [...items, sizeless]).actions).toHaveLength(3);
  });
});
