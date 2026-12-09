// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { SCROLLS_ATTRIBUTE } from "../../../../ui/focusKeys.ts";
import { focusRingShadow } from "../../../../ui/uiTheme.ts";
import {
  bindScroller,
  clearScroller,
  markScroller,
  SCROLL_RING_ROOM_ATTRIBUTE,
} from "./scroller.ts";

// Gives scroller a viewport 100 tall and a content height, which the reserve makes reserved
// taller, as narrower text wraps to more lines.
function overflow(scroller: HTMLElement, height: { content: number; reserved?: number }): void {
  Object.defineProperty(scroller, "clientHeight", { configurable: true, value: 100 });
  Object.defineProperty(scroller, "scrollHeight", {
    configurable: true,
    get: () =>
      scroller.hasAttribute(SCROLLS_ATTRIBUTE)
        ? (height.reserved ?? height.content)
        : height.content,
  });
}

// Lets the observers deliver the changes made so far.
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 10);
  });

function scroller(): HTMLElement {
  const element = document.createElement("div");
  element.append(document.createElement("p"));
  document.body.append(element);
  return element;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("markScroller", () => {
  it("marks a scroller taller than it and gives it a tab stop until it fits", () => {
    const element = scroller();
    overflow(element, { content: 300 });
    expect(markScroller({}, element)).toBe(true);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(element.tabIndex).toBe(0);
    overflow(element, { content: 80 });
    expect(markScroller({}, element)).toBe(false);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(element.hasAttribute("tabindex")).toBe(false);
  });

  it("measures without the reserve first and refits after each change of it", () => {
    const element = scroller();
    // 90 fits without the reserve, so the reserve never applies.
    overflow(element, { content: 90, reserved: 140 });
    const fit = vi.fn();
    expect(markScroller({ fit }, element)).toBe(false);
    expect(fit).not.toHaveBeenCalled();
    overflow(element, { content: 120, reserved: 140 });
    expect(markScroller({ fit }, element)).toBe(true);
    expect(fit).toHaveBeenCalledTimes(1);
    // Marked again: the reserve comes off, the content fits again, then goes back on.
    markScroller({ fit }, element);
    expect(fit).toHaveBeenCalledTimes(3);
  });

  it("keeps a scroller holding a shown, enabled control out of the Tab order", () => {
    const element = scroller();
    const button = document.createElement("button");
    element.append(button);
    overflow(element, { content: 300 });
    markScroller({}, element);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true);
    expect(element.getAttribute("tabindex")).toBe("-1");
    button.disabled = true;
    markScroller({}, element);
    expect(element.tabIndex).toBe(0);
    button.disabled = false;
    button.hidden = true;
    markScroller({}, element);
    expect(element.tabIndex).toBe(0);
    button.hidden = false;
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    overflow(element, { content: 80 });
    markScroller({}, element);
    expect(element.hasAttribute("tabindex")).toBe(false);
  });

  it("counts a control at a negative tabindex out of the Tab order", () => {
    const element = scroller();
    const row = document.createElement("button");
    row.tabIndex = -1;
    const custom = document.createElement("div");
    custom.setAttribute("tabindex", "-2");
    element.append(row, custom);
    overflow(element, { content: 300 });
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("0");
    custom.setAttribute("tabindex", "0");
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
  });

  it("counts only a hidden or inert element between the scroller and its control", () => {
    // A dialog inert until its art paints holds the scroller and its rows alike.
    const dialog = document.createElement("div");
    dialog.toggleAttribute("inert", true);
    const element = document.createElement("div");
    const group = document.createElement("div");
    group.append(document.createElement("button"));
    element.append(group);
    dialog.append(element);
    document.body.append(dialog);
    overflow(element, { content: 300 });
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    element.toggleAttribute("inert", true);
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    element.toggleAttribute("inert", false);
    group.toggleAttribute("inert", true);
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("0");
  });

  it("sets or removes the ring room before it measures, and leaves it when not given", () => {
    const element = scroller();
    // The ring room's padding makes the content taller than the viewport.
    Object.defineProperty(element, "clientHeight", { configurable: true, value: 100 });
    Object.defineProperty(element, "scrollHeight", {
      configurable: true,
      get: () => (element.hasAttribute(SCROLL_RING_ROOM_ATTRIBUTE) ? 104 : 96),
    });
    expect(markScroller({ ringRoom: true }, element)).toBe(true);
    expect(element.hasAttribute(SCROLL_RING_ROOM_ATTRIBUTE)).toBe(true);
    expect(markScroller({}, element)).toBe(true);
    clearScroller(element);
    expect(element.hasAttribute(SCROLL_RING_ROOM_ATTRIBUTE)).toBe(true);
    expect(markScroller({ ringRoom: false }, element)).toBe(false);
    expect(element.hasAttribute(SCROLL_RING_ROOM_ATTRIBUTE)).toBe(false);
  });

  it("leaves the game's own tabindex alone", () => {
    const element = scroller();
    element.tabIndex = -1;
    overflow(element, { content: 300 });
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    overflow(element, { content: 80 });
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    clearScroller(element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    // A game's tab stop on a scroller holding a control stays too.
    element.tabIndex = 0;
    element.append(document.createElement("button"));
    overflow(element, { content: 300 });
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("0");
    clearScroller(element);
    expect(element.getAttribute("tabindex")).toBe("0");
  });
});

describe("clearScroller", () => {
  it("removes the mark and the tabindex it gave", () => {
    const element = scroller();
    overflow(element, { content: 300 });
    markScroller({}, element);
    clearScroller(element);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(element.hasAttribute("tabindex")).toBe(false);
    element.append(document.createElement("button"));
    markScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("-1");
    clearScroller(element);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    expect(element.hasAttribute("tabindex")).toBe(false);
    // Cleared, a tabindex the game sets later is the game's.
    element.tabIndex = -1;
    markScroller({}, element);
    clearScroller(element);
    expect(element.getAttribute("tabindex")).toBe("-1");
  });
});

describe("bindScroller", () => {
  it("marks now and again on resize, a refit event and a shown change, until dispose", async () => {
    const element = scroller();
    const details = document.createElement("details");
    overflow(element, { content: 80 });
    const binding = bindScroller({ refit: [{ target: details, type: "toggle" }] }, element);
    expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(false);
    overflow(element, { content: 300 });
    window.dispatchEvent(new Event("resize"));
    expect(element.tabIndex).toBe(0);
    overflow(element, { content: 80 });
    details.dispatchEvent(new Event("toggle"));
    expect(element.hasAttribute("tabindex")).toBe(false);
    overflow(element, { content: 300 });
    (element.firstElementChild as HTMLElement).hidden = true;
    await vi.waitFor(() => expect(element.tabIndex).toBe(0));
    expect(binding.fit()).toBe(true);
    binding.dispose();
    binding.dispose();
    overflow(element, { content: 80 });
    window.dispatchEvent(new Event("resize"));
    details.dispatchEvent(new Event("toggle"));
    expect(element.tabIndex).toBe(0);
  });

  it("keeps -1 for rows added under a dialog inert until it paints", async () => {
    // A page's list: bound empty and detached, its rows appended, the page attached inert while
    // its art loads, then accepted, which changes no hidden attribute.
    const dialog = document.createElement("div");
    const element = document.createElement("div");
    overflow(element, { content: 80 });
    const binding = bindScroller({ ringRoom: true }, element);
    const content = document.createElement("div");
    element.append(content);
    const rows = Array.from({ length: 3 }, () => document.createElement("button"));
    content.append(...rows);
    dialog.append(element);
    overflow(element, { content: 300 });
    document.body.append(dialog);
    dialog.toggleAttribute("inert", true);
    await vi.waitFor(() => expect(element.hasAttribute(SCROLLS_ATTRIBUTE)).toBe(true));
    expect(element.getAttribute("tabindex")).toBe("-1");
    dialog.toggleAttribute("inert", false);
    await settle();
    expect(element.getAttribute("tabindex")).toBe("-1");
    binding.dispose();
  });

  it("sets the stop again as rows move into or out of the Tab order, until dispose", async () => {
    const element = scroller();
    const rows = Array.from({ length: 2 }, () => document.createElement("button"));
    for (const row of rows) {
      row.tabIndex = -1;
    }
    element.append(...rows);
    overflow(element, { content: 300 });
    const binding = bindScroller({}, element);
    expect(element.getAttribute("tabindex")).toBe("0");
    rows[0]!.removeAttribute("tabindex");
    await vi.waitFor(() => expect(element.getAttribute("tabindex")).toBe("-1"));
    rows[0]!.disabled = true;
    await vi.waitFor(() => expect(element.getAttribute("tabindex")).toBe("0"));
    rows[1]!.tabIndex = 0;
    await vi.waitFor(() => expect(element.getAttribute("tabindex")).toBe("-1"));
    rows[1]!.toggleAttribute("inert", true);
    await vi.waitFor(() => expect(element.getAttribute("tabindex")).toBe("0"));
    rows[0]!.disabled = false;
    await vi.waitFor(() => expect(element.getAttribute("tabindex")).toBe("-1"));
    binding.dispose();
    rows[0]!.disabled = true;
    await settle();
    expect(element.getAttribute("tabindex")).toBe("-1");
  });

  it("leaves a game's tabindex alone when rows change", async () => {
    const element = scroller();
    element.tabIndex = 0;
    const row = document.createElement("button");
    row.tabIndex = -1;
    element.append(row);
    overflow(element, { content: 300 });
    const binding = bindScroller({}, element);
    row.removeAttribute("tabindex");
    await settle();
    expect(element.getAttribute("tabindex")).toBe("0");
    binding.dispose();
  });
});

describe("ui.css", () => {
  const css = readFileSync(join(import.meta.dirname, "..", "ui.css"), "utf8");

  it("reserves the scroll track on a marked scroller", () => {
    const rule = /:where\(\[data-ui-scrolls\]\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain(
      "padding-inline-end: calc(var(--ui-scroll-reserve, 0) * var(--ui-unit, 1) * 1px);",
    );
  });

  it("keeps the focus ring's depth as one length on marked and ring room scrollers", () => {
    const rule =
      /:where\(\[data-ui-scrolls\], \[data-ui-scroll-ring-room\]\) \{([^}]*)\}/.exec(css)?.[1] ??
      "";
    expect(rule.replace(/\s+/g, " ")).toContain(
      "--ui-scroll-ring-room: calc( ( var(--ui-focus-ring-1-width, 2) + " +
        "var(--ui-focus-ring-2-width, 0) + var(--ui-focus-ring-3-width, 0) ) * " +
        "var(--ui-unit, 1) * 1px );",
    );
  });

  it("keeps the focus ring's depth as the scroll margin of a marked scroller's controls", () => {
    const rule =
      /:where\(\[data-ui-scrolls\]\)\s*:where\([^)]*\[tabindex\]\) \{([^}]*)\}/.exec(css)?.[1] ??
      "";
    expect(rule).toContain("scroll-margin: var(--ui-scroll-ring-room);");
  });

  it("grows a ring room scroller outward by the ring's depth around the game's padding", () => {
    const room = /:where\(\[data-ui-scroll-ring-room\]\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    // Padding and box-sizing win over the game's rules, so the margin never applies without them.
    expect(room).toContain("box-sizing: content-box !important;");
    expect(room).toContain("margin: calc(-1 * var(--ui-scroll-ring-room));");
    expect(room).toContain(
      "padding: calc(var(--ui-scroll-ring-room) + var(--ui-scroll-padding, 0px)) !important;",
    );
    const end =
      /:where\(\[data-ui-scroll-ring-room\]\[data-ui-scrolls\]\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(end.replace(/\s+/g, " ")).toContain(
      "padding-inline-end: calc( var(--ui-scroll-ring-room) + var(--ui-scroll-padding, 0px) + " +
        "var(--ui-scroll-reserve, 0) * var(--ui-unit, 1) * 1px ) !important;",
    );
  });

  // A rule's declarations with whitespace collapsed: the first after the text before it, such as
  // a forced-colours block's opening.
  const flat = (text: string) =>
    text.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const ringRule = (selector: string, before = "") => {
    const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`${escape(before)}\\s*${escape(selector)} \\{([^}]*)\\}`);
    return flat(pattern.exec(css)?.[1] ?? "");
  };

  it("draws a key's focus ring's bands inside the scroller's edge and a pointer's none", () => {
    expect(css).toMatch(
      /:where\(\[data-ui-scrolls\]:focus:not\(:focus-visible\)\) \{\s*outline: none;/,
    );
    const ring = ringRule(":where([data-ui-scrolls]:focus-visible)");
    expect(ring).toContain("outline: none;");
    expect(ring).not.toContain("box-shadow");
    // The control ring's bands, inset from the edge in, the whole depth the room's length.
    const bands = focusRingShadow("Highlight")
      .replaceAll("0 0 0 calc", "inset 0 0 0 calc")
      .split(/, (?=inset)/);
    expect(ringRule(":where([data-ui-scrolls]:focus-visible)::before")).toContain(
      `box-shadow: ${flat(
        [
          ...bands.slice(0, 2),
          "inset 0 0 0 var(--ui-scroll-ring-room) var(--ui-focus-ring-3-colour, transparent)",
        ].join(", "),
      )};`,
    );
  });

  it("draws the ring on a layer over the face and under the content that stays put", () => {
    // The scroller holds the layer in its own stacking context.
    const host = ringRule(":where([data-ui-scrolls]:focus-visible)");
    expect(host).toContain("position: relative;");
    expect(host).toContain("isolation: isolate;");
    const layer = ringRule(":where([data-ui-scrolls]:focus-visible)::before");
    for (const declaration of [
      'content: "";',
      "position: absolute;",
      "inset: 0;",
      "z-index: -1;",
      "pointer-events: none;",
      "overflow-anchor: none;",
      "animation: ui-scroll-ring-y 1ms linear both, ui-scroll-ring-x 1ms linear both;",
      "animation-timeline: scroll(nearest y), scroll(nearest x);",
      "animation-range: 0px 100000px;",
    ]) {
      expect(layer).toContain(declaration);
    }
    // The shorthand resets the timeline and range, so they follow it.
    expect(layer.indexOf("animation-timeline")).toBeGreaterThan(layer.indexOf("animation:"));
    const keyframes = (name: string) => {
      const pattern = new RegExp(`@keyframes ${name} \\{((?:[^{}]*\\{[^}]*\\})*)\\s*\\}`);
      return flat(pattern.exec(css)?.[1] ?? "");
    };
    expect(keyframes("ui-scroll-ring-y")).toBe(
      "from { translate: 0 0; } to { translate: 0 100000px; }",
    );
    expect(keyframes("ui-scroll-ring-x")).toBe(
      "from { transform: translateX(0); } to { transform: translateX(100000px); }",
    );
  });

  it("fills a ring room scroller's room with the bands in the outside ring's order", () => {
    const ring = ringRule(
      ":where([data-ui-scroll-ring-room][data-ui-scrolls]:focus-visible)::before",
    );
    expect(ring).toContain(
      "box-shadow: inset 0 0 0 calc(var(--ui-focus-ring-3-width, 0) * var(--ui-unit, 1) * 1px) " +
        "var(--ui-focus-ring-3-colour, transparent), inset 0 0 0 calc((var(--ui-focus-ring-3-width, 0) + " +
        "var(--ui-focus-ring-2-width, 0)) * var(--ui-unit, 1) * 1px) " +
        "var(--ui-focus-ring-2-colour, transparent), inset 0 0 0 var(--ui-scroll-ring-room) " +
        "var(--ui-focus-ring-1-colour, Highlight);",
    );
  });

  it("draws the whole depth inside the edge as a Highlight outline in forced colours", () => {
    const ring = ringRule(
      ":where([data-ui-scrolls]:focus-visible)",
      "@media (forced-colors: active) {",
    );
    expect(ring).toContain("outline: var(--ui-scroll-ring-room) solid Highlight;");
    expect(ring).toContain("outline-offset: calc(-1 * var(--ui-scroll-ring-room));");
  });
});
