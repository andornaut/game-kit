// Run node tests/e2e/hud-disc-strip.ts in the stock Playwright container. Trusted CDP mouse and
// touch presses play a HUD disc's pressed sprite strip at Ada's pause timing (three 35 px frames,
// 60 ms each, the last held), under reduced motion and at 0s. Every disc state is then compared,
// by computed style and screenshot, with the stylesheet less its pressed strip rules.
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { type CDPSession, chromium, type Page } from "playwright-core";
import { createServer } from "vite";

interface Sample {
  // Since the trusted pointerdown or touchstart, in ms.
  readonly t: number;
  readonly pressed: boolean;
  readonly x: string;
  readonly animations: number;
  readonly currentTime: number | null;
}

interface Snapshot {
  readonly styles: Record<string, Record<string, string>>;
  readonly png: string;
}

const FRAME = 35;
const FRAME_MS = 60;
const FRAMES = 3;
const IDS = ["strip", "instant", "vars", "plain", "bare"] as const;
const STRIP_IDS = new Set(["strip", "instant"]);
const STATES = [
  "idle",
  "focus",
  "pressed",
  "pressed-focus",
  "disabled",
  "pressed-disabled",
  "refused",
  "pressed-refused",
] as const;
const MEDIA = ["normal", "forced", "reduced"] as const;
const COLOURS = {
  disabled: "64,64,64",
  focus: "255,255,0",
  idle: "128,128,128",
  pressed: "255,0,255",
  strip: ["255,0,0", "0,255,0", "0,0,255"],
};

const svg = (fills: readonly string[]) => {
  const width = FRAME * fills.length;
  const rects = fills
    .map(
      (fill, index) =>
        `<rect x='${index * FRAME}' width='${FRAME}' height='${FRAME}' fill='rgb(${fill})'/>`,
    )
    .join("");
  const source = [
    `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${FRAME}'`,
    ` viewBox='0 0 ${width} ${FRAME}' preserveAspectRatio='none' shape-rendering='crispEdges'>`,
    `${rects}</svg>`,
  ].join("");
  return `url("data:image/svg+xml,${encodeURIComponent(source)}")`;
};
const markup = `<!doctype html>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/actionGroup.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/fixture.css">
  <main id="hud"></main>`;
const fixtureCss = `
  body { margin: 0; background: #000000; color: #f1dba7; }
  #hud { position: absolute; left: 16px; top: 24px; --ui-unit: 2; }
  .fixture-disc { --ui-hud-disc-image: ${svg([COLOURS.idle])};
    --ui-hud-disc-focus-image: ${svg([COLOURS.focus])};
    --ui-hud-disc-pressed-image: ${svg([COLOURS.pressed])};
    --ui-hud-disc-disabled-image: ${svg([COLOURS.disabled])}; }
  .fixture-strip { --ui-hud-disc-pressed-strip: ${svg(COLOURS.strip)};
    --ui-hud-disc-pressed-frames: ${FRAMES}; --ui-hud-disc-pressed-duration: ${FRAMES * FRAME_MS}ms; }
  .fixture-instant { --ui-hud-disc-pressed-duration: 0s; }
`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

const pause = (ms: number) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

async function centre(page: Page, id: string) {
  return page.evaluate((id) => {
    const { height, width, x, y } = document.getElementById(id)!.getBoundingClientRect();
    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2) };
  }, id);
}

// Starts sampling the face every frame, from the next trusted press anywhere.
const startTrace = (page: Page, id: string) =>
  page.evaluate((id) => (Reflect.get(window, "startTrace") as (id: string) => void)(id), id);
const stopTrace = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, "stopTrace") as () => Sample[])());

async function mousePress(session: CDPSession, point: { x: number; y: number }) {
  await session.send("Input.dispatchMouseEvent", { button: "none", type: "mouseMoved", ...point });
  await session.send("Input.dispatchMouseEvent", {
    button: "left",
    buttons: 1,
    clickCount: 1,
    type: "mousePressed",
    ...point,
  });
  return () =>
    session.send("Input.dispatchMouseEvent", {
      button: "left",
      buttons: 0,
      clickCount: 1,
      type: "mouseReleased",
      ...point,
    });
}

async function touchPress(session: CDPSession, point: { x: number; y: number }) {
  await session.send("Input.dispatchTouchEvent", {
    touchPoints: [{ id: 0, ...point }],
    type: "touchStart",
  });
  return () => session.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
}

// The pressed samples' distinct frames in order, and the first time each showed.
function frames(samples: readonly Sample[]) {
  const shown: { x: string; t: number }[] = [];
  for (const sample of samples.filter(({ pressed }) => pressed)) {
    if (shown.at(-1)?.x !== sample.x) {
      shown.push({ t: sample.t, x: sample.x });
    }
  }
  return shown;
}

const positions = Array.from({ length: FRAMES }, (_, index) => `${(index * 100) / (FRAMES - 1)}%`);

// Each sample's frame agrees with its animation time: frame k for [k, k + 1) x FRAME_MS.
function assertStepped(samples: readonly Sample[], label: string) {
  for (const { currentTime, x } of samples) {
    if (currentTime !== null) {
      const frame = Math.min(FRAMES - 1, Math.floor(currentTime / FRAME_MS));
      assert.equal(x, positions[frame], `${label} at ${currentTime} ms`);
    }
  }
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ hasTouch: true, viewport: { height: 200, width: 640 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.route(`${origin}fixture.css`, (route) =>
      route.fulfill({ body: fixtureCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(
      async ({ IDS }) => {
        const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
        const { createHudDisc } = (await import(
          discPath
        )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
        const groupPath = "/src/web/ui/dom/controls/actionGroup.ts";
        const { createActionGroup } = (await import(
          groupPath
        )) as typeof import("../../src/web/ui/dom/controls/actionGroup.ts");
        const holdPath = "/src/web/input/dom/holdActions.ts";
        const { bindHoldActions } = (await import(
          holdPath
        )) as typeof import("../../src/web/input/dom/holdActions.ts");
        const gatePath = "/src/input/modalInput.ts";
        const { createModalInputGate } = (await import(
          gatePath
        )) as typeof import("../../src/input/modalInput.ts");
        const classes: Record<string, string> = {
          bare: "",
          instant: "fixture-disc fixture-strip fixture-instant",
          plain: "fixture-disc",
          strip: "fixture-disc fixture-strip",
          vars: "fixture-disc fixture-strip",
        };
        const group = createActionGroup(document);
        document.getElementById("hud")!.append(group.element);
        const discs = Object.fromEntries(
          IDS.map((id) => {
            const disc = createHudDisc(document, {
              className: classes[id]!,
              getAction: () => ({ activate: () => {} }),
              name: id,
              ...(id === "strip" || id === "instant" ? { pressedStrip: true } : {}),
              rule: { holdMs: 10_000, slopPx: 8 },
              size: "ada",
              sizes: { ada: { face: 35, icon: 21 } },
            });
            disc.element.id = id;
            group.element.append(disc.element);
            return [id, disc];
          }),
        );
        group.arrange(
          { gap: "small", pressOverlap: "nearest", width: 300 },
          IDS.map((id) => ({
            element: discs[id]!.element,
            role: "secondary" as const,
            size: { height: 35, width: 35 },
          })),
        );
        // Ada's press feedback: pointer-release activation, with setPressed in onPressChange.
        const byElement = new Map(Object.values(discs).map((disc) => [disc.element, disc]));
        let pressed: (typeof discs)[string] | undefined;
        const resolve = (target: EventTarget | null) => {
          const button = target instanceof Element ? target.closest("button") : null;
          return button === null ? null : (byElement.get(button)?.holdAction() ?? null);
        };
        bindHoldActions(
          {
            activation: "pointer-release",
            guard: { gate: createModalInputGate() },
            onPressChange: (action) => {
              pressed?.setPressed(false);
              pressed =
                action === null ? undefined : byElement.get(action.element as HTMLButtonElement);
              pressed?.setPressed(true);
            },
            pointerTarget: document,
            resolve,
            resolvePointer: (event) =>
              resolve(document.elementFromPoint(event.clientX, event.clientY)),
          },
          group.element,
        );
        let downAt = 0;
        let tracing: { face: Element; button: Element; samples: unknown[] } | undefined;
        for (const type of ["pointerdown", "touchstart"]) {
          document.addEventListener(
            type,
            (event) => {
              if (event.isTrusted && downAt === 0) {
                downAt = event.timeStamp;
              }
            },
            true,
          );
        }
        const sample = () => {
          if (tracing === undefined) {
            return;
          }
          if (downAt !== 0) {
            const [animation] = tracing.face.getAnimations();
            tracing.samples.push({
              animations: tracing.face.getAnimations().length,
              currentTime: animation === undefined ? null : Number(animation.currentTime),
              pressed: tracing.button.hasAttribute("data-ui-pressed"),
              t: performance.now() - downAt,
              x: getComputedStyle(tracing.face).backgroundPositionX,
            });
          }
          requestAnimationFrame(sample);
        };
        Object.assign(window, {
          discs,
          startTrace(id: string) {
            const button = document.getElementById(id)!;
            downAt = 0;
            tracing = { button, face: button.firstElementChild!, samples: [] };
            requestAnimationFrame(sample);
          },
          stopTrace() {
            const { samples } = tracing!;
            tracing = undefined;
            return samples;
          },
        });
      },
      { IDS },
    );
    const session = await page.context().newCDPSession(page);
    const decoder = await browser.newPage();
    // The disc's colour at 30%, 50% and 70% across its centre row: one frame fills the face.
    const colours = async (id: string) => {
      const png = await page.locator(`#${id}`).screenshot();
      if (existsSync("/outputs")) {
        writeFileSync(join("/outputs", `${id}-${Date.now()}.png`), png);
      }
      return decoder.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext("2d")!;
        context.drawImage(image, 0, 0);
        return [0.3, 0.5, 0.7].map((share) => {
          const [r, g, b] = context.getImageData(
            Math.floor(image.width * share),
            Math.floor(image.height / 2),
            1,
            1,
          ).data;
          return `${r},${g},${b}`;
        });
      }, png.toString("base64"));
    };
    const all = (colour: string) => [colour, colour, colour];
    // Holds the strip's one animation at time ms.
    const seek = (id: string, ms: number) =>
      page.evaluate(
        ({ id, ms }) => {
          const animations = document.getElementById(id)!.firstElementChild!.getAnimations();
          for (const animation of animations) {
            animation.pause();
            animation.currentTime = ms;
          }
          return animations.map((animation) => ({
            duration: animation.effect!.getComputedTiming().duration,
            // A CSS animation's timing function applies per keyframe.
            easing: (animation.effect as KeyframeEffect).getKeyframes()[0]!.easing,
            name: (animation as CSSAnimation).animationName,
          }));
        },
        { id, ms },
      );
    const results: Record<string, unknown> = {};

    // 1. A trusted mouse press plays the strip at Ada's timing, then holds the last frame.
    const strip = await centre(page, "strip");
    await startTrace(page, "strip");
    let release = await mousePress(session, strip);
    await pause(450);
    let samples = await stopTrace(page);
    const mouseFrames = frames(samples);
    assertStepped(samples, "mouse press");
    assert.deepEqual(
      mouseFrames.map(({ x }) => x),
      positions,
      "every frame shows in order, mid frame included",
    );
    const held = mouseFrames.at(-1)!.t;
    assert(
      held >= (FRAMES - 1) * FRAME_MS - 1,
      `the last frame waits for the press frames: ${held}`,
    );
    assert(held <= (FRAMES - 1) * FRAME_MS + 150, `the last frame follows promptly: ${held}`);
    assert(samples.filter(({ pressed }) => pressed).at(-1)!.x === "100%");
    assert.deepEqual(await colours("strip"), all(COLOURS.strip[2]!), "held frame");
    await pause(1000);
    assert.deepEqual(await colours("strip"), all(COLOURS.strip[2]!), "still held a second later");
    await release();
    assert.deepEqual(await colours("strip"), all(COLOURS.idle), "released");
    results.mouse = mouseFrames;

    // 2. Each frame of the same press by time, held there, by screenshot; a new press restarts.
    await startTrace(page, "strip");
    release = await mousePress(session, strip);
    const timing = await seek("strip", FRAME_MS / 2);
    assert.deepEqual(timing, [
      {
        duration: FRAMES * FRAME_MS,
        easing: `steps(${FRAMES}, jump-none)`,
        name: "ui-hud-disc-pressed-strip",
      },
    ]);
    const seen = [];
    for (const [frame, colour] of COLOURS.strip.entries()) {
      // eslint-disable-next-line no-await-in-loop
      await seek("strip", frame * FRAME_MS + FRAME_MS / 2);
      // eslint-disable-next-line no-await-in-loop
      seen.push(await colours("strip"));
      assert.deepEqual(seen.at(-1), all(colour), `frame ${frame}`);
    }
    samples = await stopTrace(page);
    assert.equal(samples.find(({ pressed }) => pressed)?.x, "0%", "a new press restarts the strip");
    await release();
    results.seek = { seen, timing };

    // 3. A trusted touch press plays and holds the strip the same way.
    await startTrace(page, "strip");
    release = await touchPress(session, strip);
    await pause(450);
    samples = await stopTrace(page);
    assertStepped(samples, "touch press");
    assert.deepEqual(
      frames(samples).map(({ x }) => x),
      positions,
    );
    assert.deepEqual(await colours("strip"), all(COLOURS.strip[2]!), "touch held frame");
    await release();
    results.touch = frames(samples);

    // 4. Reduced motion, or the game's own 0s duration, shows the last frame at once.
    const instantly = async (id: string) => {
      await startTrace(page, id);
      const release = await mousePress(session, await centre(page, id));
      await pause(200);
      const samples = (await stopTrace(page)).filter(({ pressed }) => pressed);
      const colour = await colours(id);
      await release();
      assert(samples.length > 0, id);
      assert(
        samples.every(({ x }) => x === "100%"),
        `${id}: ${JSON.stringify(samples)}`,
      );
      assert.deepEqual(colour, all(COLOURS.strip[2]!), id);
      return samples[0];
    };
    await page.emulateMedia({ reducedMotion: "reduce" });
    results.reduced = await instantly("strip");
    assert.equal((results.reduced as Sample).animations, 0);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    results.instant = await instantly("instant");

    // 5. Every state of every disc, in each media, against the stylesheet less its strip rules.
    const snapshot = async (id: string, state: (typeof STATES)[number]): Promise<Snapshot> => {
      if (state.includes("focus")) {
        await page.keyboard.press("Tab");
      }
      const styles = await page.evaluate(
        ({ id, state }) => {
          const disc = (
            Reflect.get(window, "discs") as Record<string, { setPressed(p: boolean): void }>
          )[id]!;
          const button = document.getElementById(id) as HTMLButtonElement;
          for (const other of document.querySelectorAll("button")) {
            other.disabled = false;
            other.removeAttribute("aria-disabled");
          }
          disc.setPressed(state.includes("pressed"));
          if (state.includes("focus")) {
            // After the trusted Tab, so the focus is focus-visible.
            button.focus();
            if (!button.matches(":focus-visible")) {
              throw new Error(`${id} is not focus-visible`);
            }
          } else {
            (document.activeElement as HTMLElement | null)?.blur();
          }
          button.disabled = state.includes("disabled");
          if (state.includes("refused")) {
            button.setAttribute("aria-disabled", "true");
          }
          const dump = (element: Element, pseudo?: string) => {
            const css = getComputedStyle(element, pseudo);
            return Object.fromEntries(
              Array.from({ length: css.length }, (_, index) => {
                const name = css.item(index);
                return [name, css.getPropertyValue(name)];
              }),
            );
          };
          const face = button.firstElementChild!;
          return {
            button: dump(button),
            face: dump(face),
            "face::before": dump(face, "::before"),
            "press::before": dump(button, "::before"),
          };
        },
        { id, state },
      );
      const png = (await page.locator(`#${id}`).screenshot()).toString("base64");
      await page.evaluate((id) => {
        const discs = Reflect.get(window, "discs") as Record<
          string,
          { setPressed(p: boolean): void }
        >;
        discs[id]!.setPressed(false);
      }, id);
      return { png, styles };
    };
    const capture = async () => {
      const out: Record<string, Snapshot> = {};
      for (const media of MEDIA) {
        // eslint-disable-next-line no-await-in-loop
        await page.emulateMedia({
          forcedColors: media === "forced" ? "active" : "none",
          reducedMotion: media === "reduced" ? "reduce" : "no-preference",
        });
        for (const id of IDS) {
          for (const state of STATES) {
            // eslint-disable-next-line no-await-in-loop
            out[`${media} ${id} ${state}`] = await snapshot(id, state);
          }
        }
      }
      await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
      return out;
    };
    const current = await capture();
    const removed = await page.evaluate(() => {
      const sheet = [...document.styleSheets].find((entry) => entry.href?.includes("hudDisc.css"))!;
      const texts: string[] = [];
      const prune = (list: CSSStyleSheet | CSSMediaRule) => {
        for (let index = list.cssRules.length - 1; index >= 0; index -= 1) {
          const rule = list.cssRules[index]!;
          if (rule instanceof CSSMediaRule) {
            prune(rule);
            if (rule.cssRules.length === 0) {
              texts.push(rule.cssText);
              list.deleteRule(index);
            }
          } else if (rule.cssText.includes("pressed-strip")) {
            texts.push(rule.cssText);
            list.deleteRule(index);
          }
        }
      };
      prune(sheet);
      return texts;
    });
    // The play rule, its keyframes, the reduced motion stop and its emptied block, and the forced
    // colours stop.
    assert.equal(removed.length, 5, JSON.stringify(removed));
    const baseline = await capture();
    const changed: string[] = [];
    for (const [key, before] of Object.entries(baseline)) {
      const after = current[key]!;
      const [media, id, state] = key.split(" ") as [string, string, string];
      const playing = STRIP_IDS.has(id) && /^pressed(-focus)?$/.test(state);
      const differences = Object.entries(before.styles).flatMap(([part, values]) =>
        Object.keys({ ...values, ...after.styles[part] })
          .filter((name) => values[name] !== after.styles[part]![name])
          .map((name) => `${part} ${name}`),
      );
      if (!playing) {
        assert.deepEqual(differences, [], `${key} computed`);
        assert.equal(after.png, before.png, `${key} screenshot`);
        continue;
      }
      // An enabled pressed strip disc changes only its face's image, position, size and
      // animation; forced colours keep the system fill and draw identically.
      for (const difference of differences) {
        assert.match(
          difference,
          /^face (background-(image|position(-[xy])?|size)|animation(-[a-z-]+)?)$/,
          key,
        );
      }
      if (media === "forced") {
        assert.equal(after.png, before.png, `${key} screenshot`);
        assert.equal(after.styles.face!["background-image"], "none", key);
        assert.equal(after.styles.face!["animation-name"], "none", key);
      } else {
        changed.push(key);
      }
    }
    // Only the strip discs' enabled pressed faces in normal and reduced media changed.
    assert.deepEqual(
      changed.sort(),
      ["normal", "reduced"]
        .flatMap((media) =>
          [...STRIP_IDS].flatMap((id) => [
            `${media} ${id} pressed`,
            `${media} ${id} pressed-focus`,
          ]),
        )
        .sort(),
    );
    results.compared = { changed, removed, snapshots: Object.keys(baseline).length };
    console.log(JSON.stringify({ browser: browser.version(), results }, null, 1));
    console.log(
      `PASS HUD disc pressed strip: 4 trusted press cases, ${Object.keys(baseline).length} state comparisons`,
    );
    await decoder.close();
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
