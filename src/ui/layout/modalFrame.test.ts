import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MODAL_CONTENT } from "../../modalLayout.ts";
import type { Rect } from "../../rect.ts";
import { type ActionProjection, arrangeActions } from "../actions/actionGroup.ts";
import {
  MODAL_FRAME,
  modalCardWidth,
  type ModalFrameContext,
  modalFrameRooms,
  type ModalFrameSizes,
  placeModalFrame,
} from "./modalFrame.ts";

// Ada's and Chibi's families and close control: a 24 face 6 in from the corner.
const WIDE = { large: 688, medium: 500, small: 400 } as const;
const WIDE_CLOSE = { face: { height: 24, width: 24, x: 6, y: 6 } } as const;
// Archie's: a 20 face 6 in from the corner, in a 48 target at the corner itself.
const NARROW = { large: 328, medium: 264 } as const;
const NARROW_CLOSE = {
  face: { height: 20, width: 20, x: 6, y: 6 },
  press: { height: 48, width: 48, x: 0, y: 0 },
} as const;

const card = (extra: Partial<ModalFrameContext> = {}): ModalFrameContext => ({
  content: { height: 540, width: 960, x: 0, y: 0 },
  families: WIDE,
  family: "medium",
  ...extra,
});

describe("modalFrameRooms", () => {
  it("takes the shared padding, gap and screen margin", () => {
    expect(MODAL_FRAME).toEqual({ gap: 8, margin: 16, padding: MODAL_CONTENT.padding });
  });

  it("sizes a card by its family, clamped inside the screen margin", () => {
    expect(modalFrameRooms(card())).toEqual({ body: 468, card: 500, footer: 468, title: 468 });
    expect(
      modalFrameRooms(card({ content: { height: 540, width: 400, x: 0, y: 0 }, family: "large" }))
        .card,
    ).toBe(368);
  });

  it("reserves the whole close target plus the gap on both sides of the title", () => {
    // The target reaches 6 past the right edge: 48 - 6 + 8 = 50 each side.
    expect(modalFrameRooms(card({ close: WIDE_CLOSE })).title).toBe(400);
    // Archie: 48 + 8 = 56 each side of a 264 card.
    expect(
      modalFrameRooms({
        close: NARROW_CLOSE,
        content: { height: 640, width: 360, x: 0, y: 0 },
        families: NARROW,
        family: "medium",
      }).title,
    ).toBe(152);
  });

  it("refuses invalid frames", () => {
    expect(() => modalFrameRooms(card({ family: "huge" }))).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ families: { medium: 500.5 } }))).toThrow(RangeError);
    expect(() =>
      modalFrameRooms(card({ content: { height: 540, width: 32, x: 0, y: 0 } })),
    ).toThrow(RangeError);
    expect(() =>
      modalFrameRooms({
        content: { height: 10, width: 10, x: 0, y: 0 },
        family: "medium",
        variant: "fullScreen",
      }),
    ).toThrow(RangeError);
    expect(() =>
      modalFrameRooms(
        card({ close: { face: WIDE_CLOSE.face, press: { height: 20, width: 20, x: 6, y: 6 } } }),
      ),
    ).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ gap: 0.5 }))).toThrow(RangeError);
    expect(() =>
      modalFrameRooms(card({ close: WIDE_CLOSE, families: { tiny: 100 }, family: "tiny" })),
    ).toThrow(RangeError);
  });
});

describe("modalCardWidth", () => {
  it("is the card width placeModalFrame gives the same family and content width", () => {
    for (const width of [960, 532, 400, 100]) {
      for (const family of ["large", "medium", "small"]) {
        const content = { height: 540, width, x: 0, y: 0 };
        expect(modalCardWidth({ families: WIDE, family }, width)).toBe(
          modalFrameRooms(card({ content, family })).card,
        );
      }
    }
    expect(modalCardWidth({ families: WIDE, family: "large" }, 400)).toBe(368);
    expect(modalCardWidth({ families: WIDE, family: "large", margin: 0 }, 400)).toBe(400);
    expect(modalCardWidth({ families: NARROW, family: "large", margin: 8 }, 360)).toBe(328);
  });

  it("refuses an unknown family, fractions and no room inside the margin", () => {
    expect(() => modalCardWidth({ families: WIDE, family: "huge" }, 960)).toThrow(RangeError);
    expect(() => modalCardWidth({ families: WIDE, family: "toString" }, 960)).toThrow(RangeError);
    expect(() => modalCardWidth({ families: { a: 10.5 }, family: "a" }, 960)).toThrow(RangeError);
    expect(() => modalCardWidth({ families: WIDE, family: "small", margin: -1 }, 960)).toThrow(
      RangeError,
    );
    expect(() => modalCardWidth({ families: WIDE, family: "small" }, 960.5)).toThrow(RangeError);
    expect(() => modalCardWidth({ families: WIDE, family: "small" }, 32)).toThrow(RangeError);
  });
});

describe("placeModalFrame", () => {
  it("centres a card fitted to its content, with the close target exactly where it is drawn", () => {
    const layout = placeModalFrame(card({ close: WIDE_CLOSE }), {
      body: 100,
      footer: 48,
      title: { height: 28 },
    });
    // Header 28 + 2 x 16 = 60, over the 42 + 8 the close target needs; body 100; gap 8, footer
    // 48, padding 16.
    expect(layout.card).toEqual({ height: 232, width: 500, x: 230, y: 154 });
    expect(layout.header).toEqual({ height: 60, width: 500, x: 230, y: 154 });
    expect(layout.title).toEqual({ height: 28, width: 400, x: 280, y: 170 });
    expect(layout.body).toEqual({ height: 100, width: 500, x: 230, y: 214 });
    expect(layout.bodyInset).toEqual({ bottom: 0, left: 16, right: 16, top: 0 });
    expect(layout.footer).toEqual({ height: 48, width: 468, x: 246, y: 322 });
    expect(layout.scrolls).toBe(false);
    expect(layout.close).toEqual({
      face: { height: 24, width: 24, x: 700, y: 160 },
      outset: { bottom: 12, left: 12, right: 12, top: 12 },
      // Never clamped: it reaches 6 past the card's top and right edges.
      press: { height: 48, width: 48, x: 688, y: 148 },
    });
  });

  it("places Archie's off-centre target at the card's corner", () => {
    const layout = placeModalFrame(
      {
        close: NARROW_CLOSE,
        content: { height: 640, width: 360, x: 0, y: 0 },
        families: NARROW,
        family: "medium",
      },
      { body: 40, footer: 48, title: { height: 15, inset: 24 } },
    );
    expect(layout.header.height).toBe(63);
    expect(layout.title).toMatchObject({
      width: 152,
      x: layout.card.x + 56,
      y: layout.card.y + 24,
    });
    const right = layout.card.x + layout.card.width;
    expect(layout.close).toEqual({
      face: { height: 20, width: 20, x: right - 26, y: layout.card.y + 6 },
      outset: { bottom: 22, left: 22, right: 6, top: 6 },
      press: { height: 48, width: 48, x: right - 48, y: layout.card.y },
    });
  });

  it("puts the odd unit right and below when centring", () => {
    const layout = placeModalFrame(card({ content: { height: 141, width: 533, x: 3, y: 5 } }), {
      body: 20,
      title: { height: 20 },
    });
    // 533 - 32 = 501 room for a 500 card; height 52 + 20 + 16 = 88 in 141.
    expect(layout.card).toEqual({ height: 88, width: 500, x: 3 + 16, y: 5 + 26 });
    const odd = placeModalFrame(card(), { body: 20, title: { height: 21 } });
    expect(odd.title.y - odd.header.y).toBe(16);
    expect(odd.header.height).toBe(53);
  });

  it("keeps the bottom padding inside a body without a footer", () => {
    const layout = placeModalFrame(card(), { body: 30, title: { height: 20 } });
    expect(layout.footer).toBeUndefined();
    expect(layout.bodyInset.bottom).toBe(16);
    expect(layout.body.height).toBe(46);
    expect(layout.card.height).toBe(52 + 46);
  });

  it("caps the card's height at the content rect less the margins and scrolls the body", () => {
    const layout = placeModalFrame(card({ content: { height: 300, width: 960, x: 0, y: 0 } }), {
      body: 1000,
      footer: 48,
      title: { height: 28 },
    });
    expect(layout.card).toMatchObject({ height: 268, y: 16 });
    expect(layout.body.height).toBe(268 - 60 - 72);
    expect(layout.scrolls).toBe(true);
    expect(layout.footer!.y + layout.footer!.height).toBe(16 + 268 - 16);
  });

  it("lowers the body so its press areas clear the close target by the gap", () => {
    const layout = placeModalFrame(card({ close: WIDE_CLOSE }), {
      body: 48,
      bodyOutset: 12,
      title: { height: 20 },
    });
    // The target's bottom is 42 below the card's top: 42 + 8 + 12.
    expect(layout.header.height).toBe(62);
    expect(layout.title.y - layout.card.y).toBe(21);
  });

  it("moves the title by the game's ink offset", () => {
    const plain = placeModalFrame(card(), { body: 0, title: { height: 20 } });
    const inked = placeModalFrame(card(), { body: 0, title: { height: 20, inkOffset: -2 } });
    expect(inked.title.y).toBe(plain.title.y - 2);
    expect(inked.header).toEqual(plain.header);
  });

  it("makes a full-screen frame the content rect with the close anchored to the view", () => {
    const content = { height: 400, width: 800, x: 10, y: 20 };
    const layout = placeModalFrame(
      { close: { face: { height: 24, width: 24, x: 8, y: 8 } }, content, variant: "fullScreen" },
      { body: 1000, footer: 48, title: { height: 28 } },
    );
    expect(layout.card).toEqual(content);
    expect(layout.close!.face).toEqual({ height: 24, width: 24, x: 10 + 800 - 32, y: 28 });
    expect(layout.body.height).toBe(400 - 60 - 72);
    expect(layout.scrolls).toBe(true);
    const short = placeModalFrame(
      { content, variant: "fullScreen" },
      { body: 10, title: { height: 28 } },
    );
    expect(short.body.height).toBe(400 - 60);
    expect(short.scrolls).toBe(false);
  });

  it("projects every edge through the game's projection", () => {
    const layout = placeModalFrame(
      card({ close: WIDE_CLOSE, project: { x: (edge) => 2 * edge, y: (edge) => 3 * edge } }),
      { body: 100, footer: 48, title: { height: 28 } },
    );
    expect(layout.card).toEqual({ height: 696, width: 1000, x: 460, y: 462 });
    expect(layout.close!.outset).toEqual({ bottom: 36, left: 24, right: 24, top: 36 });
    expect(() =>
      placeModalFrame(card({ project: { x: (edge) => edge / 3, y: (edge) => edge } }), {
        body: 0,
        title: { height: 20 },
      }),
    ).toThrow(RangeError);
  });

  it("refuses sizes that are not whole units or a header and footer taller than the room", () => {
    expect(() => placeModalFrame(card(), { body: 1.5, title: { height: 20 } })).toThrow(RangeError);
    expect(() =>
      placeModalFrame(card(), { body: 0, title: { height: 20, inkOffset: 0.5 } }),
    ).toThrow(RangeError);
    expect(() =>
      placeModalFrame(card({ content: { height: 100, width: 960, x: 0, y: 0 } }), {
        body: 0,
        footer: 48,
        title: { height: 28 },
      }),
    ).toThrow(RangeError);
  });
});

// Archie's frameless full-screen page (Pet shop, Logbook, Help), from its own data: a 360x560
// screen under a 40 tall top bar; the 16 modal padding; a header of 63, the 15 rows of a 5-row
// capital at scale 3 with the padding and the 8 gap above and below; content 8 in from each side;
// Back 48 tall and 12 above the screen's foot; the 8 gap over Back.
const ARCHIE_PAGE = {
  context: {
    content: { height: 520, width: 360, x: 0, y: 40 },
    insets: { bottom: 12, side: 8 },
    variant: "page",
  },
  sizes: { body: 600, footer: 48, title: { height: 15, inset: 24 } },
} as const satisfies { context: ModalFrameContext; sizes: ModalFrameSizes };
// Archie's own rects: the title row its ink is centred in (cardTitleRow), the region from the
// header to the gap over Back that holds its tabs, list and scrollbar, and Back at its 128 width.
const ARCHIE = {
  back: { height: 48, width: 128, x: 116, y: 500 },
  region: { height: 500 - 8 - 103, width: 360, x: 0, y: 103 },
  title: { height: 15, width: 328, x: 16, y: 64 },
} as const;

// Archie's DOM grid (domScale gridX, gridY and gridRect): a game edge's exact device place from
// the layer's grid-snapped corner, rounded to whole art pixels.
function archieGrid(scale: { dpr: number; origin: { x: number; y: number }; unit: number }) {
  const art = Math.max(1, Math.floor(scale.unit * scale.dpr + 1e-9));
  const axis = (origin: number) => (edge: number) => {
    const exact = (origin + edge * scale.unit) * scale.dpr - Math.round(origin * scale.dpr);
    return Math.round(exact / art) * art;
  };
  const project: ActionProjection = { x: axis(scale.origin.x), y: axis(scale.origin.y) };
  const gridRect = (rect: Rect): Rect => {
    const left = project.x(rect.x);
    const top = project.y(rect.y);
    return {
      height: Math.max(art, project.y(rect.y + rect.height) - top),
      width: Math.max(art, project.x(rect.x + rect.width) - left),
      x: left,
      y: top,
    };
  };
  return { gridRect, project };
}

describe("a page", () => {
  it("places Archie's page parts exactly where Archie draws them", () => {
    const layout = placeModalFrame(ARCHIE_PAGE.context, ARCHIE_PAGE.sizes);
    expect(layout.variant).toBe("page");
    expect(layout.card).toEqual(ARCHIE_PAGE.context.content);
    expect(layout.header).toEqual({ height: 63, width: 360, x: 0, y: 40 });
    expect(layout.title).toEqual(ARCHIE.title);
    expect(layout.body).toEqual(ARCHIE.region);
    expect(layout.bodyInset).toEqual({ bottom: 0, left: 8, right: 8, top: 0 });
    expect(layout.footer).toEqual({ height: 48, width: 344, x: 8, y: 500 });
    expect(layout.scrolls).toBe(true);
    expect(layout.close).toBeUndefined();
    const footer = layout.footer!;
    // Back's width follows its label's ink; Archie centres it across the padded page.
    for (const width of [128, 49, 75, 96, 327]) {
      const size = { height: 48, width };
      const [archie] = arrangeActions(
        { axis: "row", pressOverlap: "nearest", width: 360 - 2 * 16 },
        [{ key: "back", role: "primary", size }],
      ).actions;
      const [back] = arrangeActions({ origin: footer, variant: "footer", width: footer.width }, [
        { key: "back", role: "primary", size },
      ]).actions;
      expect(back).toMatchObject({
        face: { ...size, x: 16 + (archie as { face: Rect }).face.x, y: 500 },
      });
    }
    expect(
      arrangeActions({ origin: footer, variant: "footer", width: footer.width }, [
        { key: "back", role: "primary", size: { height: 48, width: 128 } },
      ]).actions[0],
    ).toMatchObject({ face: ARCHIE.back });
  });

  it.each([
    { dpr: 1, origin: { x: 0, y: 0 }, unit: 1 },
    { dpr: 2, origin: { x: 10.25, y: 3.5 }, unit: 1.5 },
    { dpr: 3, origin: { x: 0, y: 17.4 }, unit: 2.1 },
    { dpr: 2.625, origin: { x: 41.3, y: 0.7 }, unit: 1.17 },
  ])("lands on Archie's device grid at $unit units and DPR $dpr", (scale) => {
    const { gridRect, project } = archieGrid(scale);
    const layout = placeModalFrame({ ...ARCHIE_PAGE.context, project }, ARCHIE_PAGE.sizes);
    expect(layout.title).toEqual(gridRect(ARCHIE.title));
    expect(layout.body).toEqual(gridRect(ARCHIE.region));
    expect(layout.card).toEqual(gridRect(ARCHIE_PAGE.context.content));
    const unprojected = placeModalFrame(ARCHIE_PAGE.context, ARCHIE_PAGE.sizes).footer!;
    const [back] = arrangeActions(
      { origin: unprojected, project, variant: "footer", width: unprojected.width },
      [{ key: "back", role: "primary", size: { height: 48, width: 128 } }],
    ).actions;
    expect(back).toMatchObject({ face: gridRect(ARCHIE.back) });
  });

  it("takes no width family", () => {
    expect(() =>
      modalFrameRooms({ ...ARCHIE_PAGE.context, families: WIDE, family: "medium" }),
    ).toThrow(RangeError);
  });
});

describe("insets, an untitled frame and a placed backdrop", () => {
  it("defaults each inset to the padding", () => {
    const sizes = { body: 30, footer: 48, title: { height: 20 } };
    expect(placeModalFrame(card({ insets: { bottom: 16, side: 16 } }), sizes)).toEqual(
      placeModalFrame(card(), sizes),
    );
    expect(modalFrameRooms(card({ insets: { side: 4 } }))).toEqual({
      body: 492,
      card: 500,
      footer: 492,
      title: 468,
    });
    const open = placeModalFrame(card({ insets: { bottom: 6 } }), { body: 30 });
    expect(open.bodyInset.bottom).toBe(6);
    expect(open.body.height).toBe(36);
    expect(() => modalFrameRooms(card({ insets: { side: 1.5 } }))).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ insets: { bottom: -1 } }))).toThrow(RangeError);
  });

  it("gives a frame without a title the padding or the close clearance as its header", () => {
    const plain = placeModalFrame(card(), { body: 40 });
    expect(plain.header.height).toBe(16);
    expect(plain.body.y).toBe(plain.card.y + 16);
    expect(plain.title).toEqual({
      height: 0,
      width: 468,
      x: plain.card.x + 16,
      y: plain.card.y + 8,
    });
    const closeable = placeModalFrame(card({ close: WIDE_CLOSE }), { body: 40, bodyOutset: 12 });
    // The target's bottom is 42 below the card's top: 42 + 8 + 12.
    expect(closeable.header.height).toBe(62);
  });

  it("places a backdrop independent of the content rect", () => {
    const backdrop = { height: 600, width: 1200, x: -120, y: -30 };
    expect(placeModalFrame(card(), { body: 0 }).backdrop).toBeUndefined();
    const layout = placeModalFrame(
      card({ backdrop, project: { x: (edge) => 2 * edge, y: (edge) => 2 * edge } }),
      { body: 0 },
    );
    expect(layout.backdrop).toEqual({ height: 1200, width: 2400, x: -240, y: -60 });
    expect(() =>
      placeModalFrame(card({ backdrop: { ...backdrop, width: 0 } }), { body: 0 }),
    ).toThrow(RangeError);
    expect(() => placeModalFrame(card({ backdrop: { ...backdrop, x: 0.5 } }), { body: 0 })).toThrow(
      RangeError,
    );
  });
});

describe("a header start slot", () => {
  // Ada's Station balances: two 20 icons, each 6 from its number, 8 apart, in a 20 line.
  const BALANCES = { height: 20, width: 125 } as const;
  const sizes = { body: 100, title: { height: 28 } } as const;
  const station = card({ close: WIDE_CLOSE, family: "large" });

  it("changes nothing else for start content inside the close clearance", () => {
    // 16 + 26 + 8 = 50, the close clearance.
    const plain = placeModalFrame(station, sizes);
    const { start, ...rest } = placeModalFrame(
      { ...station, start: { height: 20, width: 26 } },
      sizes,
    );
    expect(rest).toStrictEqual(plain);
    expect(modalFrameRooms({ ...station, start: { height: 20, width: 26 } })).toStrictEqual(
      modalFrameRooms(station),
    );
    // The padding in from the card's left edge, centred down the 60 header.
    expect(start).toEqual({ height: 20, width: 26, x: plain.card.x + 16, y: plain.card.y + 20 });
  });

  it("mirrors wider start content's clearance, so the title stays centred in a narrower room", () => {
    const layout = placeModalFrame({ ...station, start: BALANCES }, sizes);
    // 16 + 125 + 8 = 149 each side of a 688 card.
    expect(modalFrameRooms({ ...station, start: BALANCES }).title).toBe(688 - 2 * 149);
    expect(layout.title).toEqual({
      height: 28,
      width: 390,
      x: layout.card.x + 149,
      y: layout.card.y + 16,
    });
    const right = layout.card.x + layout.card.width - (layout.title.x + layout.title.width);
    expect(right).toBe(layout.title.x - layout.card.x);
    expect(layout.start).toEqual({
      height: 20,
      width: 125,
      x: layout.card.x + 16,
      y: layout.card.y + 20,
    });
    expect(layout.start!.x + layout.start!.width + 8).toBe(layout.title.x);
    expect(layout.close).toEqual(placeModalFrame(station, sizes).close);
    // An odd card keeps both clearances equal.
    const odd = placeModalFrame(
      { ...station, content: { height: 540, width: 361, x: 0, y: 0 }, start: BALANCES },
      sizes,
    );
    expect(odd.card.width).toBe(329);
    expect(odd.title).toMatchObject({ width: 329 - 298, x: odd.card.x + 149 });
  });

  it("refuses start content that leaves the title no room, as a close control would", () => {
    // 2 x (16 + 225 + 8) = 498 leaves 2 of a 500 card; 226 leaves none.
    const medium = card({ close: WIDE_CLOSE, start: { height: 20, width: 225 } });
    expect(modalFrameRooms(medium).title).toBe(2);
    expect(() => modalFrameRooms(card({ start: { height: 20, width: 226 } }))).toThrow(
      new RangeError("The modal frame leaves no room for its title or body"),
    );
    expect(() =>
      placeModalFrame(card({ close: WIDE_CLOSE, start: { height: 20, width: 226 } }), sizes),
    ).toThrow(RangeError);
  });

  it("grows the header to hold start content with the padding above and below", () => {
    // Untitled without a close: the padding, grown to 20 + 2 x 16.
    const untitled = placeModalFrame(card({ start: BALANCES }), { body: 40 });
    expect(untitled.header.height).toBe(52);
    expect(untitled.start).toEqual({
      height: 20,
      width: 125,
      x: untitled.card.x + 16,
      y: untitled.card.y + 16,
    });
    expect(untitled.title).toEqual({
      height: 0,
      width: 500 - 2 * 149,
      x: untitled.card.x + 149,
      y: untitled.card.y + 26,
    });
    expect(untitled.body.y).toBe(untitled.card.y + 52);
    // A start taller than the title box and its insets; the odd unit goes below.
    const tall = placeModalFrame(card({ start: { height: 41, width: 30 } }), sizes);
    expect(tall.header.height).toBe(73);
    expect(tall.start!.y - tall.card.y).toBe(16);
    expect(tall.title.y - tall.card.y).toBe(22);
  });

  it("places start content on a full-screen frame, a page and through a projection", () => {
    const content = { height: 640, width: 360, x: 0, y: 0 };
    for (const variant of ["fullScreen", "page"] as const) {
      const layout = placeModalFrame(
        { close: WIDE_CLOSE, content, start: BALANCES, variant },
        sizes,
      );
      expect(layout.start).toEqual({ height: 20, width: 125, x: 16, y: 20 });
      expect(layout.title).toMatchObject({ width: 360 - 298, x: 149 });
    }
    const projected = placeModalFrame(
      { ...station, project: { x: (edge) => 2 * edge, y: (edge) => 3 * edge }, start: BALANCES },
      sizes,
    );
    const units = placeModalFrame({ ...station, start: BALANCES }, sizes);
    expect(projected.start).toEqual({
      height: 60,
      width: 250,
      x: 2 * units.start!.x,
      y: 3 * units.start!.y,
    });
  });

  it("refuses start sizes that are not whole units", () => {
    expect(() => modalFrameRooms(card({ start: { height: 20, width: 1.5 } }))).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ start: { height: -1, width: 20 } }))).toThrow(RangeError);
    expect(placeModalFrame(card({ start: { height: 0, width: 0 } }), sizes).start).toMatchObject({
      height: 0,
      width: 0,
    });
  });
});

describe("frames without start content", () => {
  // The recorded rooms and layouts of 45 frames without start content: nine contexts, among them
  // every variant, close geometry, insets, a placed backdrop and named projections, by five sets
  // of sizes.
  const PROJECTIONS: Readonly<Record<string, ActionProjection>> = {
    double: { x: (edge) => 2 * edge, y: (edge) => 3 * edge },
    grid: { x: (edge) => 3 * edge, y: (edge) => 3 * edge + 1 },
  };
  const BASELINE = JSON.parse(
    readFileSync(join(import.meta.dirname, "modalFrame.baseline.json"), "utf8"),
  ) as readonly {
    readonly context: Omit<ModalFrameContext, "project"> & { readonly project?: string };
    readonly layout: unknown;
    readonly name: string;
    readonly rooms: unknown;
    readonly sizes: ModalFrameSizes;
  }[];

  it.each(BASELINE.map((entry) => [entry.name, entry] as const))(
    "places %s as its recorded baseline",
    (_, { context, layout, rooms, sizes }) => {
      const { project, ...rest } = context;
      const resolved = project === undefined ? rest : { ...rest, project: PROJECTIONS[project]! };
      expect(modalFrameRooms(resolved)).toStrictEqual(rooms);
      expect(placeModalFrame(resolved, sizes)).toStrictEqual(layout);
    },
  );
});

describe("a header end slot", () => {
  it("sits the gap before the close target, centred down the header, clearing the title", () => {
    const skip = { height: 24, width: 60 };
    const layout = placeModalFrame(card({ close: WIDE_CLOSE, end: skip }), {
      body: 0,
      title: { height: 28 },
    });
    // The close target reaches 50 in with its gap; the end content and the gap add 68.
    expect(layout.end).toEqual({ height: 24, width: 60, x: 230 + 390, y: layout.card.y + 18 });
    expect(layout.title).toMatchObject({ width: 500 - 2 * 118, x: 230 + 118 });
    expect(layout.close!.press.x).toBe(layout.end!.x + 60 + 8);
  });

  it("sits the padding in from the end edge without a close and grows the header", () => {
    const layout = placeModalFrame(card({ end: { height: 40, width: 60 } }), {
      body: 0,
      title: { height: 20 },
    });
    expect(layout.end).toMatchObject({ x: 230 + 500 - 16 - 60, y: layout.card.y + 16 });
    expect(layout.header.height).toBe(40 + 32);
    expect(modalFrameRooms(card({ end: { height: 40, width: 60 } })).title).toBe(500 - 2 * 84);
  });

  it("refuses end content that leaves the title no room or is not whole units", () => {
    expect(() =>
      modalFrameRooms(card({ close: WIDE_CLOSE, end: { height: 2, width: 200 } })),
    ).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ end: { height: 2, width: 2.5 } }))).toThrow(RangeError);
  });
});

describe("a lead column", () => {
  it("puts the body and footer the gap after the column, which lengthens the card", () => {
    const context = card({ close: WIDE_CLOSE, lead: 200 });
    expect(modalFrameRooms(context)).toMatchObject({ body: 260, footer: 260 });
    const layout = placeModalFrame(context, {
      body: 100,
      footer: 48,
      lead: 300,
      title: { height: 28 },
    });
    expect(layout.card).toMatchObject({ height: 376, x: 230 });
    expect(layout.lead).toEqual({ height: 300, width: 200, x: 246, y: layout.card.y + 60 });
    expect(layout.body).toEqual({ height: 244, width: 284, x: 446, y: layout.card.y + 60 });
    expect(layout.bodyInset).toEqual({ bottom: 0, left: 8, right: 16, top: 0 });
    expect(layout.footer).toMatchObject({ width: 260, x: 454 });
    // A shorter lead column leaves the body its natural height.
    const short = placeModalFrame(context, {
      body: 100,
      footer: 48,
      lead: 20,
      title: { height: 28 },
    });
    expect(short.body.height).toBe(100);
  });

  it("refuses a column without its height, a height without its column, and no room", () => {
    expect(() => placeModalFrame(card({ lead: 200 }), { body: 0 })).toThrow(RangeError);
    expect(() => placeModalFrame(card(), { body: 0, lead: 10 })).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ lead: 460 }))).toThrow(RangeError);
    expect(() => modalFrameRooms(card({ lead: 0 }))).toThrow(RangeError);
  });
});

describe("a bleeding body, a content-sized title and a title clearance", () => {
  const content = { height: 400, width: 800, x: 0, y: 0 };

  it("makes the body the whole full-screen frame under its header and footer", () => {
    const sizes = { body: 1000, footer: 48, title: { height: 28 } };
    const plain = placeModalFrame({ close: WIDE_CLOSE, content, variant: "fullScreen" }, sizes);
    const layout = placeModalFrame(
      { bleed: true, close: WIDE_CLOSE, content, variant: "fullScreen" },
      sizes,
    );
    expect(layout.body).toEqual(content);
    expect(layout.bodyInset).toEqual({ bottom: 0, left: 0, right: 0, top: 0 });
    expect(layout.scrolls).toBe(true);
    expect([layout.header, layout.footer, layout.close]).toEqual([
      plain.header,
      plain.footer,
      plain.close,
    ]);
    expect(() => modalFrameRooms(card({ bleed: true }))).toThrow(RangeError);
    expect(() => modalFrameRooms({ bleed: true, content, lead: 100, variant: "page" })).toThrow(
      RangeError,
    );
  });

  it("centres a title box narrower than its room, such as a pill", () => {
    const pill = placeModalFrame(card(), { body: 0, title: { height: 28, width: 100 } });
    expect(pill.title).toMatchObject({ width: 100, x: 230 + 200 });
    const wide = placeModalFrame(card(), { body: 0, title: { height: 28, width: 1000 } });
    expect(wide.title).toMatchObject({ width: 468, x: 246 });
    expect(() => placeModalFrame(card(), { body: 0, title: { height: 28, width: 0 } })).toThrow(
      RangeError,
    );
  });

  it("keeps the title clear of a page's corner button on both sides", () => {
    const layout = placeModalFrame(
      { content, titleClearance: 64, variant: "page" },
      { body: 0, title: { height: 28 } },
    );
    expect(layout.title).toMatchObject({ width: 800 - 128, x: 64 });
    expect(modalFrameRooms({ content, titleClearance: 8, variant: "page" }).title).toBe(768);
    expect(() => modalFrameRooms({ content, titleClearance: -1, variant: "page" })).toThrow(
      RangeError,
    );
  });
});
