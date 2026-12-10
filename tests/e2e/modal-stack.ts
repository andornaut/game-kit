// Run node tests/e2e/modal-stack.ts in the stock Playwright container. Opens card A on a modal
// layer drawn in stack order while the game's required loading runs. An update offer made then is
// held: no card shows and back reaches the game. Once loading finishes the update offer card
// opens pinned on top, then card B (a Kit modal frame), which goes beneath the offer and above A.
// Back cancels the offer, the focus returns to B and Escape closes B, then A. Back with no offer
// reaches the game. A second offer's Update now closes the card while its switch runs, and back
// then reaches neither the offer nor the game. The game's back listeners, capture and not, are
// added before the offer card, and back over the offer never reaches them. At each step it checks
// the focus, the stack, the draw order and the pixels: one dim shows, under the top card (A's layer
// dims through a game rule on data-ui-modal-covered, B and the offer through the frame backdrop).
// Screenshots go to /outputs when it is mounted.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Page } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/dialogs/modalFrame.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <div id="overlay">
    <div id="hud"><button id="opener" type="button">Menu</button></div>
    <div id="update" class="layer"></div>
    <div id="b" class="layer"></div>
    <div id="a" class="layer game-dim"><section id="a-dialog"><button id="a-ok">OK</button></section></div>
  </div>`;
// White under a half-black dim, a red card A, a green card B and a blue offer card.
const fixtureCss = `
  body { margin: 0; background: #ffffff; font: 400 16px/20px "Liberation Sans", sans-serif; }
  #overlay { position: fixed; inset: 0; }
  #hud { position: absolute; right: 0; bottom: 0; }
  .layer { position: absolute; inset: 0; pointer-events: none; }
  .layer > * { pointer-events: auto; }
  .game-dim { background: rgb(0 0 0 / 50%); }
  .game-dim[data-ui-modal-covered] { background: transparent; }
  #a:not(:has([aria-modal])) { visibility: hidden; }
  #a-dialog { position: absolute; left: 0; top: 0; width: 100px; height: 60px;
    background: #ff0000; }
  #b, #update { --ui-modal-backdrop: rgb(0 0 0 / 50%); }
  .fixture-b { background: #00ff00; }
  .fixture-offer { background: #0000ff; }
  button { box-sizing: border-box; min-width: 24px; min-height: 24px; padding: 0 4px; border: 0;
    font: inherit; }
`;
const [WHITE, RED, GREEN] = [
  [255, 255, 255],
  [255, 0, 0],
  [0, 255, 0],
] as const;

interface State {
  readonly covered: string[];
  readonly focus: string;
  readonly opened: string[];
  readonly order: string[];
  readonly pauses: boolean;
}

interface Points {
  readonly a: readonly [number, number];
  readonly b: readonly [number, number];
  readonly empty: readonly [number, number];
}

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const save = (page: Page, name: string) =>
  existsSync("/outputs") ? page.screenshot({ path: join("/outputs", `${name}.png`) }) : undefined;
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// Builds the layer, card A, card B and the offer card, and opens A.
async function build(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const paths = {
      actions: "/src/web/ui/dom/controls/actionRoot.ts",
      attempts: "/src/load/loadingAttempts.ts",
      back: "/src/web/pwa/backNavigation.ts",
      card: "/src/web/ui/dom/dialogs/modalCard.ts",
      frame: "/src/web/ui/dom/dialogs/modalFrame.ts",
      input: "/src/input/modalInput.ts",
      layer: "/src/web/ui/dom/dialogs/modalLayer.ts",
      offer: "/src/web/pwa/dom/launch/updateOffer.ts",
      offerCard: "/src/web/pwa/dom/launch/updateOfferCard.ts",
      pageBack: "/src/web/pwa/dom/pageBackNavigation.ts",
    };
    const [
      actionRoot,
      attempts,
      back,
      modalCard,
      modalFrame,
      modalInput,
      modalLayer,
      updateOffer,
      offerCard,
      pageBack,
    ] = (await Promise.all([
      import(paths.actions),
      import(paths.attempts),
      import(paths.back),
      import(paths.card),
      import(paths.frame),
      import(paths.input),
      import(paths.layer),
      import(paths.offer),
      import(paths.offerCard),
      import(paths.pageBack),
    ])) as [
      typeof import("../../src/web/ui/dom/controls/actionRoot.ts"),
      typeof import("../../src/load/loadingAttempts.ts"),
      typeof import("../../src/web/pwa/backNavigation.ts"),
      typeof import("../../src/web/ui/dom/dialogs/modalCard.ts"),
      typeof import("../../src/web/ui/dom/dialogs/modalFrame.ts"),
      typeof import("../../src/input/modalInput.ts"),
      typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts"),
      typeof import("../../src/web/pwa/dom/launch/updateOffer.ts"),
      typeof import("../../src/web/pwa/dom/launch/updateOfferCard.ts"),
      typeof import("../../src/web/pwa/dom/pageBackNavigation.ts"),
    ];
    const overlay = document.getElementById("overlay")!;
    const gate = modalInput.createModalInputGate();
    const actions = actionRoot.createActionRoot(
      // The root's own gate: the cards' scopes on gate would hold every root press.
      {
        current: () => true,
        guard: { gate: modalInput.createModalInputGate() },
        holdMs: 500,
        slopPx: () => 5,
      },
      overlay,
    );
    const layer = modalLayer.createModalLayer(overlay, undefined, { drawOrder: "stack" });
    const content = () => ({ height: innerHeight, width: innerWidth, x: 0, y: 0 });
    // Card B: a Kit frame with one button, wider than the offer card.
    const frameB = modalFrame.createModalFrame(document, {
      id: "card-b",
      skinClassName: "fixture-b",
      title: "Station",
    });
    const okB = document.createElement("button");
    okB.id = "b-ok";
    okB.textContent = "Trade";
    frameB.content.append(okB);
    document.getElementById("b")!.append(frameB.element);
    frameB.element.hidden = true;
    const cardB = modalCard.mountModalCard(
      { content, families: { wide: 440 }, family: "wide" },
      frameB,
    );
    const state = updateOffer.createUpdateOfferState({ failure: "retry" });
    // The game's required loading: one boot lease, loading until the fixture finishes it.
    let boot: "loading" | "ready" = "loading";
    const loading = attempts.createRequiredLoading([{ retry: () => {}, status: () => boot }]);
    const dismissed: string[] = [];
    // The game's back listeners, added before the offer card, which back over the offer never
    // reaches.
    const gameBacks: string[] = [];
    window.addEventListener(back.PAGE_BACK_EVENT, () => gameBacks.push("capture"), true);
    window.addEventListener(back.PAGE_BACK_EVENT, () => gameBacks.push("bubble"));
    offerCard.mountUpdateOfferCard(
      {
        actions,
        appearance: { frame: { skinClassName: "fixture-offer" } },
        back: window,
        card: {
          content,
          families: { small: 240 },
          family: "small",
          frame: { close: { face: { height: 24, width: 24, x: 6, y: 6 } } },
        },
        host: document.getElementById("update")!,
        input: gate,
        layer,
        loading,
        pause: () => () => {},
        save: () => {},
      },
      state,
    );
    const aDialog = document.getElementById("a-dialog")!;
    let closeA: () => void = () => {};
    let sessionB: { close(): void } | undefined;
    const name = (element: Element | null) =>
      element === null
        ? "none"
        : (element.id ||
            element.getAttribute("aria-label") ||
            element.textContent?.trim() ||
            element.tagName) + (element.closest("#update") === null ? "" : "@offer");
    Object.assign(window, {
      fixture: {
        // A Back the page's back navigation keeps on the game, routed as it routes it.
        back: () => pageBack.routePageBack(window),
        dismissed,
        gameBacks,
        loaded: () => {
          boot = "ready";
          loading.invalidate();
        },
        offer: () =>
          state.offer({
            dismiss: () => dismissed.push("offer"),
            updateNow: () => new Promise<void>(() => {}),
            version: "2",
          }),
        openA: () => {
          closeA = layer.open(
            { close: () => closeA(), focus: document.getElementById("a-ok")! },
            aDialog,
          );
        },
        openB: () => {
          frameB.element.hidden = false;
          cardB.fit();
          sessionB = frameB.open({
            close: () => {
              sessionB?.close();
              frameB.element.hidden = true;
            },
            focus: okB,
            input: gate,
            layer,
          });
        },
        state: () => ({
          covered: [...overlay.children]
            .filter((child) => child.hasAttribute(modalLayer.MODAL_COVERED_ATTRIBUTE))
            .map((child) => child.id),
          focus: name(document.activeElement),
          opened: layer.dialogs().map((dialog) => dialog.closest(".layer")?.id ?? dialog.id),
          order: [...overlay.children].map((child) => child.id),
          pauses: layer.pauses(),
        }),
      },
    });
    document.getElementById("opener")!.focus();
    (window as unknown as { fixture: { openA(): void } }).fixture.openA();
  });
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 360, width: 640 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    const decoder = await browser.newPage();
    const pixels = async (points: readonly (readonly [number, number])[]) => {
      const data = (await page.screenshot({ animations: "disabled" })).toString("base64");
      return decoder.evaluate(
        async ({ data, points }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(image, 0, 0);
          return points.map(([x, y]) => [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]);
        },
        { data, points },
      );
    };
    const fixture = <T>(call: string) =>
      page.evaluate(
        (call) =>
          (window as unknown as { fixture: Record<string, () => unknown> }).fixture[call]!(),
        call,
      ) as Promise<T>;
    const expectState = async (step: string, expected: Omit<State, "focus">, focus: RegExp) => {
      const found = await fixture<State>("state");
      console.log(JSON.stringify({ step, ...found }));
      const { focus: focused, ...rest } = found;
      assert.deepEqual(rest, expected, step);
      assert.match(focused, focus, `${step} focus`);
    };
    // Each colour at the points, dimmed by the number of half-black dims over it.
    const dimmed = (colour: readonly number[], dims: number) =>
      colour.map((channel) => channel / 2 ** dims);
    const expectPixels = async (
      step: string,
      points: Points,
      expected: Record<keyof Points, readonly number[]>,
    ) => {
      const keys = ["a", "b", "empty"] as const;
      const found = await pixels(keys.map((key) => points[key]));
      console.log(JSON.stringify({ pixels: found, step }));
      keys.forEach((key, index) => {
        found[index]!.forEach((channel, at) => {
          assert.ok(
            Math.abs(channel - expected[key][at]!) <= 2,
            `${step} ${key}: ${found[index]!.join(",")} for ${expected[key].join(",")}`,
          );
        });
      });
      await save(page, `modal-stack-${step}`);
    };
    await page.goto(origin);
    await build(page);
    await page.keyboard.press("Shift");
    await expectState(
      "a",
      { covered: [], opened: ["a"], order: ["hud", "update", "b", "a"], pauses: true },
      /^a-ok$/,
    );
    const backs = () =>
      page.evaluate(() => {
        const { dismissed, gameBacks } = (
          window as unknown as { fixture: { dismissed: string[]; gameBacks: string[] } }
        ).fixture;
        return { dismissed, gameBacks };
      });
    await fixture("offer");
    await expectState(
      "held",
      { covered: [], opened: ["a"], order: ["hud", "update", "b", "a"], pauses: true },
      /^a-ok$/,
    );
    assert.equal(await page.locator("#update .ui-modal-frame").isVisible(), false, "held");
    await fixture("back");
    assert.deepEqual(
      await backs(),
      { dismissed: [], gameBacks: ["capture", "bubble"] },
      "back while held",
    );
    await fixture("loaded");
    await expectState(
      "offer",
      { covered: ["a"], opened: ["a", "update"], order: ["hud", "b", "a", "update"], pauses: true },
      /@offer$/,
    );
    await fixture("openB");
    await expectState(
      "b-beneath",
      {
        covered: ["a", "b"],
        opened: ["a", "b", "update"],
        order: ["hud", "a", "b", "update"],
        pauses: true,
      },
      /@offer$/,
    );
    // Points in A clear of its button, in B outside the offer card, and in neither.
    const points = await page.evaluate(() => {
      const offer = document.querySelector("#update .ui-modal-card")!.getBoundingClientRect();
      const b = document.querySelector("#b .ui-modal-card")!.getBoundingClientRect();
      const a = document.getElementById("a-dialog")!.getBoundingClientRect();
      return {
        a: [Math.round(a.right - 6), Math.round(a.bottom - 6)],
        b: [Math.round(b.x + 6), Math.round(b.y + b.height / 2)],
        empty: [innerWidth - 4, Math.round(innerHeight / 2)],
        offerLeft: offer.x,
      } as Points & { offerLeft: number };
    });
    assert.ok(points.b[0] < points.offerLeft, "B's point lies outside the offer card");
    await expectPixels("b-beneath", points, {
      a: dimmed(RED, 1),
      b: dimmed(GREEN, 1),
      empty: dimmed(WHITE, 1),
    });
    // Tab stays in the offer card.
    for (let step = 0; step < 4; step++) {
      // Each key follows the one before it.
      // eslint-disable-next-line no-await-in-loop
      await page.keyboard.press("Tab");
      // eslint-disable-next-line no-await-in-loop
      assert.match((await fixture<State>("state")).focus, /@offer$/, `Tab ${step}`);
    }
    await fixture("back");
    assert.deepEqual(
      await backs(),
      { dismissed: ["offer"], gameBacks: ["capture", "bubble"] },
      "back over the offer",
    );
    await expectState(
      "back",
      { covered: ["a"], opened: ["a", "b"], order: ["hud", "a", "b", "update"], pauses: true },
      /^b-ok$/,
    );
    await expectPixels("back", points, {
      a: dimmed(RED, 1),
      b: GREEN,
      empty: dimmed(WHITE, 1),
    });
    await page.keyboard.press("Escape");
    await expectState(
      "escape-b",
      { covered: [], opened: ["a"], order: ["hud", "a", "b", "update"], pauses: true },
      /^a-ok$/,
    );
    await expectPixels("escape-b", points, {
      a: RED,
      b: dimmed(WHITE, 1),
      empty: dimmed(WHITE, 1),
    });
    await page.keyboard.press("Escape");
    await expectState(
      "escape-a",
      { covered: [], opened: [], order: ["hud", "a", "b", "update"], pauses: false },
      /^opener$/,
    );
    await expectPixels("escape-a", points, { a: WHITE, b: WHITE, empty: WHITE });
    await fixture("back");
    assert.deepEqual(
      await backs(),
      { dismissed: ["offer"], gameBacks: ["capture", "bubble", "capture", "bubble"] },
      "back with no offer",
    );
    await fixture("offer");
    await expectState(
      "offer-again",
      { covered: [], opened: ["update"], order: ["hud", "a", "b", "update"], pauses: true },
      /@offer$/,
    );
    await page.getByRole("button", { name: "Update now" }).click();
    await expectState(
      "switching",
      { covered: [], opened: [], order: ["hud", "a", "b", "update"], pauses: false },
      /^opener$/,
    );
    assert.equal(await page.locator("#update .ui-modal-frame").isVisible(), false, "no card");
    await expectPixels("switching", points, { a: WHITE, b: WHITE, empty: WHITE });
    await fixture("back");
    await page.keyboard.press("Escape");
    assert.deepEqual(
      await backs(),
      { dismissed: ["offer"], gameBacks: ["capture", "bubble", "capture", "bubble"] },
      "back while switching",
    );
    await decoder.close();
    console.log(
      "PASS the update offer waits for loading, stays pinned over a stack under one dim and " +
        "closes as Update now switches",
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
