// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import type { Rect } from "../../../../rect.ts";
import { mountModalCard } from "./modalCard.ts";
import { createModalFrame } from "./modalFrame.ts";

const FAMILIES = { large: 688, medium: 500, small: 400 } as const;

function heightOf(element: HTMLElement, px: number): void {
  vi.spyOn(element, "getClientRects").mockReturnValue([
    { height: px, width: 0 },
  ] as unknown as DOMRectList);
  const read = window.getComputedStyle.bind(window);
  const previous = vi.mocked(window.getComputedStyle).getMockImplementation?.() ?? read;
  vi.spyOn(window, "getComputedStyle").mockImplementation((target, pseudo) =>
    target === element
      ? ({ boxSizing: "border-box", height: `${px}px`, width: "0px" } as CSSStyleDeclaration)
      : previous(target, pseudo),
  );
}

function card() {
  const frame = createModalFrame(document, { id: "settings", title: "Settings" });
  document.body.append(frame.element);
  heightOf(frame.title, 28);
  heightOf(frame.content, 100);
  return frame;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("mountModalCard", () => {
  it("fits at the reported content rect and family, and refits on its events", () => {
    const frame = card();
    const events = new EventTarget();
    let content: Rect | undefined;
    const mounted = mountModalCard(
      {
        content: () => content,
        families: FAMILIES,
        family: "medium",
        refit: [{ target: events, type: "resize" }],
      },
      frame,
    );
    expect(mounted.fit()).toBeUndefined();
    expect(mounted.bodyRoom()).toBeUndefined();
    content = { height: 540, width: 960, x: 0, y: 0 };
    events.dispatchEvent(new Event("resize"));
    expect(frame.card.style.getPropertyValue("--ui-modal-card-width")).toBe("500");
    // 540 less the margins, the 60 header and no footer, with the bottom padding in the body.
    expect(mounted.bodyRoom()).toBe(540 - 32 - 60);
    expect(mounted.setFamily("large")?.frame.card.width).toBe(688);
    content = { height: 540, width: 400, x: 0, y: 0 };
    events.dispatchEvent(new Event("resize"));
    expect(frame.card.style.getPropertyValue("--ui-modal-card-width")).toBe("368");
    mounted.dispose();
    content = { height: 540, width: 960, x: 0, y: 0 };
    events.dispatchEvent(new Event("resize"));
    expect(frame.card.style.getPropertyValue("--ui-modal-card-width")).toBe("368");
  });

  it("fits again when the fonts finish loading and when an element in the card is shown or hidden", async () => {
    const fonts = new EventTarget();
    Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
    try {
      const frame = card();
      let width = 960;
      const fits = vi.fn(() => ({ height: 540, width, x: 0, y: 0 }));
      const mounted = mountModalCard(
        { content: fits, families: FAMILIES, family: "medium" },
        frame,
      );
      mounted.fit();
      width = 400;
      fonts.dispatchEvent(new Event("loadingdone"));
      expect(frame.card.style.getPropertyValue("--ui-modal-card-width")).toBe("368");
      const row = document.createElement("p");
      frame.content.append(row);
      await Promise.resolve();
      const before = fits.mock.calls.length;
      row.hidden = true;
      await Promise.resolve();
      expect(fits.mock.calls.length).toBe(before + 1);
      mounted.dispose();
      row.hidden = false;
      fonts.dispatchEvent(new Event("loadingdone"));
      await Promise.resolve();
      expect(fits.mock.calls.length).toBe(before + 1);
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  });

  it("keeps the last layout when the room is too small and reports the miss", () => {
    const frame = card();
    const misses: RangeError[] = [];
    let content: Rect = { height: 540, width: 960, x: 0, y: 0 };
    const mounted = mountModalCard(
      {
        content: () => content,
        families: FAMILIES,
        family: "small",
        onMiss: (error) => misses.push(error),
      },
      frame,
    );
    const fitted = mounted.fit();
    content = { height: 540, width: 20, x: 0, y: 0 };
    expect(mounted.fit()).toEqual(fitted);
    expect(misses).toHaveLength(1);
    expect(frame.card.style.getPropertyValue("--ui-modal-card-width")).toBe("400");
  });

  it("logs a miss the game does not take once until a fit succeeds, and keeps the last layout", () => {
    const frame = card();
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let content: Rect = { height: 540, width: 960, x: 0, y: 0 };
    const mounted = mountModalCard(
      { content: () => content, families: FAMILIES, family: "small" },
      frame,
    );
    const fitted = mounted.fit();
    content = { height: 540, width: 20, x: 0, y: 0 };
    expect([mounted.fit(), mounted.fit()]).toEqual([fitted, fitted]);
    expect(log.mock.calls).toEqual([["Modal card: layout miss", expect.any(RangeError)]]);
    content = { height: 540, width: 960, x: 0, y: 0 };
    mounted.fit();
    content = { height: 540, width: 20, x: 0, y: 0 };
    mounted.fit();
    expect(log).toHaveBeenCalledTimes(2);
    mounted.dispose();
    log.mockRestore();
  });
});
