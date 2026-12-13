// @vitest-environment happy-dom
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";

import { progressBarLayout, type ProgressBarStyle } from "../../../progress.ts";
import type { Rect } from "../../../rect.ts";
import {
  createDomProgressBar,
  type DomProgressTiming,
  PROGRESS_BAR_BAND_CLASS,
  PROGRESS_BAR_CLASS,
  PROGRESS_BAR_PROPERTIES,
  progressBarMarkup,
  progressBarPixelProperties,
} from "./progressBar.ts";

const COMPARED = [
  "background-color",
  "height",
  "left",
  "overflow",
  "pointer-events",
  "position",
  "top",
  "transform",
  "width",
  ...Object.values(PROGRESS_BAR_PROPERTIES),
];

// Each element's tag and attributes other than style, with its children's, in tree order.
interface Shape {
  readonly attributes: Readonly<Record<string, string | null>>;
  readonly children: readonly Shape[];
  readonly tag: string;
}
const shape = (element: Element, omit: readonly string[] = []): Shape => ({
  attributes: Object.fromEntries(
    element
      .getAttributeNames()
      .filter((name) => name !== "style" && !omit.includes(name))
      .sort()
      .map((name) => [name, element.getAttribute(name)]),
  ),
  children: [...element.children].map((child) => shape(child)),
  tag: element.tagName,
});

const treeOf = (element: Element): Element[] => [
  element,
  ...[...element.children].flatMap((child) => treeOf(child)),
];

// The computed values of root and each element under it, in tree order, on a page of its own
// holding css and body.
const render = (css: string, body: string, rootSelector: string, compared = COMPARED) => {
  const page = new Window();
  page.document.head.innerHTML = `<style>${css}</style>`;
  page.document.body.innerHTML = body;
  const root = page.document.querySelector(rootSelector)!;
  return treeOf(root as unknown as Element).map((element) => {
    const computed = page.getComputedStyle(element as never);
    return Object.fromEntries(compared.map((name) => [name, computed.getPropertyValue(name)]));
  });
};

const style: ProgressBarStyle = {
  border: 1,
  fills: [0xffff00, 0xffaa00],
  frame: 0x102030,
  frameAlpha: 0.5,
  track: 0x333333,
};
const frame = { height: 6, width: 102, x: 10, y: 20 };
const timing = { cycleMs: 1200, fadeMs: 150, fullMs: 250, segment: 0.3 };

describe("progressBarMarkup", () => {
  it("writes createDomProgressBar's pending markup with the caller's id and name", () => {
    const parent = document.createElement("div");
    const mounted = createDomProgressBar({ frame, style, timing }, parent).element;
    mounted.id = "bar";
    mounted.setAttribute("aria-label", "Loading");
    const host = document.createElement("div");
    const { html } = progressBarMarkup({ frame, id: "bar", label: "Loading", style, timing });
    host.innerHTML = html;

    expect(host.children).toHaveLength(1);
    expect(shape(host.firstElementChild!)).toEqual(shape(mounted));
    expect(shape(host.firstElementChild!).attributes).toEqual({
      "aria-label": "Loading",
      "aria-valuemax": "1",
      "aria-valuemin": "0",
      class: PROGRESS_BAR_CLASS,
      "data-state": "pending",
      id: "bar",
      role: "progressbar",
    });
    expect(html).not.toContain("style");
  });

  it("renders what createDomProgressBar writes from script", () => {
    const parent = document.createElement("div");
    const mounted = createDomProgressBar({ frame, style, timing }, parent).element;
    const { css, html } = progressBarMarkup({ frame, id: "bar", style, timing });

    expect(render(css, html, "#bar")).toEqual(
      render("", mounted.outerHTML, `.${PROGRESS_BAR_CLASS}`),
    );
  });

  it("names the bar by the ids aria-labelledby lists and escapes attribute text", () => {
    const { html } = progressBarMarkup({
      frame,
      id: "bar",
      label: `A "b" & <c>`,
      labelledBy: "game",
      style,
    });

    expect(html).toContain(' aria-label="A &quot;b&quot; &amp; &lt;c&gt;"');
    expect(html).toContain(' aria-labelledby="game"');
  });

  it("holds the caller's trailing markup after the bands", () => {
    const host = document.createElement("div");
    host.innerHTML = progressBarMarkup({
      frame,
      id: "bar",
      style,
      trailingHtml: '<div class="rule"></div>',
    }).html;
    const bar = host.firstElementChild!;

    expect([...bar.children].map((child) => child.className)).toEqual([
      "",
      PROGRESS_BAR_BAND_CLASS,
      PROGRESS_BAR_BAND_CLASS,
      "rule",
    ]);
  });

  it("leaves timing to the stylesheet without it", () => {
    const { css } = progressBarMarkup({ frame, id: "bar", style });

    expect(css).not.toContain("--progress-bar");
  });

  it.each(["", "1bar", "bar baz", "bar.baz", "-bar"])("rejects the id %j", (id) => {
    expect(() => progressBarMarkup({ frame, id, style })).toThrow(RangeError);
  });

  it("rejects what createDomProgressBar rejects", () => {
    expect(() =>
      progressBarMarkup({ frame, id: "bar", style, timing: { ...timing, fullMs: -1 } }),
    ).toThrow(RangeError);
    expect(() =>
      progressBarMarkup({ frame, id: "bar", style: { ...style, trackAlpha: 2 } }),
    ).toThrow(RangeError);
  });
});

describe("progressBarMarkup in a caller unit", () => {
  // Ada the Navigator's boot bar: its 720 x 2 track and band with the caller's rule below, the
  // vertical unit fitting 720 x 360 into the view and the bar stretched to the view's width.
  const adaStyle: ProgressBarStyle = {
    border: 0,
    fills: [0xf4e8c8],
    frame: 0x1b1a24,
    frameAlpha: 0,
    track: 0x1b1a24,
    trackAlpha: 0.6,
  };
  const adaFrame = { height: 2, width: 720, x: 0, y: 0 };
  const adaTiming = { cycleMs: 1500, fadeMs: 150, fullMs: 250, segment: 0.3 };

  it("writes every length in the unit and travels the segment continuously", () => {
    const { css } = progressBarMarkup({
      frame: adaFrame,
      id: "boot-progress",
      style: adaStyle,
      timing: adaTiming,
      unit: { x: "var(--boot-unit)", y: "var(--boot-unit)" },
    });

    expect(css).toContain(
      [
        "#boot-progress {",
        "  position: absolute;",
        "  height: calc(2 * var(--boot-unit));",
        "  left: calc(0 * var(--boot-unit));",
        "  top: calc(0 * var(--boot-unit));",
        "  width: calc(720 * var(--boot-unit));",
        "  background-color: rgba(27, 26, 36, 0);",
        "  pointer-events: none;",
        "  --progress-bar-cycle: 1500ms;",
        "  --progress-bar-fade: 150ms;",
        "  --progress-bar-full: 250ms;",
        "  --progress-bar-segment: 0.3;",
        "}",
      ].join("\n"),
    );
    expect(css).toContain("background-color: rgba(27, 26, 36, 0.6);");
    expect(css).not.toContain("px");
  });

  it("takes a unit per axis", () => {
    const { css } = progressBarMarkup({
      frame: adaFrame,
      id: "boot-progress",
      style: adaStyle,
      unit: { x: "calc(100vw / 720)", y: "var(--boot-unit)" },
    });

    expect(css).toContain("height: calc(2 * var(--boot-unit));");
    expect(css).toContain("width: calc(720 * calc(100vw / 720));");
  });
});

// Chibi's Way Home's pre-script bar generator (src/build/loadingHtml.ts), verbatim but for its
// constants, which come in as arguments: the oracle the shared markup must render as.
const chibiLoading = (
  style: ProgressBarStyle,
  PROGRESS_RECT: Rect,
  LOADING_TIMING: DomProgressTiming,
) => {
  const layout = progressBarLayout(style, PROGRESS_RECT, 1);
  const timingProperties = Object.entries({
    [PROGRESS_BAR_PROPERTIES.cycle]: `${LOADING_TIMING.cycleMs}ms`,
    [PROGRESS_BAR_PROPERTIES.fade]: `${LOADING_TIMING.fadeMs}ms`,
    [PROGRESS_BAR_PROPERTIES.full]: `${LOADING_TIMING.fullMs}ms`,
    [PROGRESS_BAR_PROPERTIES.segment]: String(LOADING_TIMING.segment),
    ...progressBarPixelProperties(style, LOADING_TIMING, PROGRESS_RECT),
  })
    .map(([name, value]) => `${name}: ${value};`)
    .join(" ");
  const colour = (value: number) => `#${value.toString(16).padStart(6, "0")}`;
  const px = ({ height, width, x, y }: { height: number; width: number; x: number; y: number }) =>
    `left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px;`;
  const LOADING_CSS = `
#game { position: relative; }
#game-loading {
  position: absolute; top: 0; left: 50%; width: ${PROGRESS_RECT.width}px;
  height: ${PROGRESS_RECT.height}px; pointer-events: none; z-index: 1;
  transform: translateX(-50%) scale(var(--loading-scale,1)); transform-origin: top center;
}
#game-loading > .${PROGRESS_BAR_CLASS} {
  position: absolute; ${px(layout.frame)} background: ${colour(style.frame)};
}
#game-loading > .${PROGRESS_BAR_CLASS} {
  ${timingProperties}
}
#game-loading > .${PROGRESS_BAR_CLASS} > div { position: absolute; }
#game-loading > .${PROGRESS_BAR_CLASS} > :first-child {
  ${px(layout.track)} background: ${colour(style.track)};
}
#game-loading .${PROGRESS_BAR_BAND_CLASS} { overflow: hidden; }
#game-loading .${PROGRESS_BAR_BAND_CLASS} > * { height: 100%; }
${layout.fills
  .map(
    (fill, index) => `#game-loading > .${PROGRESS_BAR_CLASS} > :nth-child(${index + 2}) {
  ${px(fill)}
}
#game-loading > .${PROGRESS_BAR_CLASS} > :nth-child(${index + 2}) > * {
  background: ${colour(style.fills[index]!)};
}`,
  )
  .join("\n")}
`;
  const bands = layout.fills
    .map(() => `<div class="${PROGRESS_BAR_BAND_CLASS}"><div></div></div>`)
    .join("");
  const html = [
    `<div id="game-loading"><div class="${PROGRESS_BAR_CLASS}" data-state="pending"`,
    'role="progressbar" aria-labelledby="game" aria-valuemin="0"',
    `aria-valuemax="1"><div></div>${bands}</div></div>`,
  ].join(" ");
  // The wrapper rules Chibi keeps once the shared markup replaces its own.
  const wrapperCss = LOADING_CSS.slice(0, LOADING_CSS.indexOf(`#game-loading > .`));
  return { css: LOADING_CSS, html, wrapperCss };
};

describe("progressBarMarkup for Chibi's Way Home", () => {
  const chibiStyle = { border: 0, fills: [0x5fcde4], frame: 0x3f3f74, track: 0x3f3f74 };
  const chibiRect = { height: 2, width: 720, x: 0, y: 0 };
  const chibiTiming = { cycleMs: 1500, fadeMs: 150, fullMs: 250, segment: 0.25 };

  it.each([
    ["Chibi's bar", chibiStyle, chibiRect],
    ["a bordered two-band bar", { ...style, frameAlpha: 1 }, { ...frame, x: 0, y: 0 }],
  ])("renders %s as Chibi's own markup does", (_name, barStyle, barRect) => {
    const chibi = chibiLoading(barStyle, barRect, chibiTiming);
    const shared = progressBarMarkup({
      frame: barRect,
      id: "game-loading-bar",
      labelledBy: "game",
      style: barStyle,
      timing: chibiTiming,
    });
    // Chibi's bar inherits the wrapper's pointer-events, which happy-dom does not compute.
    const page = (css: string, html: string) =>
      render(
        css,
        `<div id="game">${html}</div>`,
        "#game-loading",
        COMPARED.filter((name) => name !== "pointer-events"),
      );
    const sharedHtml = `<div id="game-loading">${shared.html}</div>`;

    expect(page(chibi.wrapperCss + shared.css, sharedHtml)).toEqual(page(chibi.css, chibi.html));
    const host = document.createElement("div");
    host.innerHTML = chibi.html;
    const chibiBar = host.firstElementChild!.firstElementChild!;
    host.innerHTML = sharedHtml;
    expect(shape(host.firstElementChild!.firstElementChild!, ["id"])).toEqual(shape(chibiBar));
  });
});
