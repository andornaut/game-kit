// Run node tests/e2e/foreground-key-repeat.ts in the stock Playwright container. Trusted CDP key
// events hold a focus-move key and the activation keys over a list on the foreground router.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { type CDPSession, chromium } from "playwright-core";
import { createServer } from "vite";

interface Key {
  readonly code: string;
  readonly key: string;
  readonly text?: string;
  readonly vk: number;
}

interface Down {
  readonly code: string;
  readonly repeat: boolean;
  readonly trusted: boolean;
}

const COUNT = 5;
const REPEATS = 3;
const ARROW_DOWN: Key = { code: "ArrowDown", key: "ArrowDown", vk: 40 };
const KEY_S: Key = { code: "KeyS", key: "s", text: "s", vk: 83 };
const ENTER: Key = { code: "Enter", key: "Enter", text: "\r", vk: 13 };
const KEY_E: Key = { code: "KeyE", key: "e", text: "e", vk: 69 };
const rows = Array.from(
  { length: COUNT },
  (_, index) => `<button id="b${index}">${index}</button>`,
);
const markup = `<!doctype html>
  <main id="list">${rows.join("")}</main>`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

// One held key: a press, its auto-repeats and the release, each a trusted browser event.
async function hold(session: CDPSession, { code, key, text, vk }: Key) {
  for (let count = 0; count <= REPEATS; count++) {
    // Each key event follows the one before it.
    // eslint-disable-next-line no-await-in-loop
    await session.send("Input.dispatchKeyEvent", {
      autoRepeat: count > 0,
      code,
      key,
      type: text === undefined ? "rawKeyDown" : "keyDown",
      windowsVirtualKeyCode: vk,
      ...(text === undefined ? {} : { text, unmodifiedText: text }),
    });
  }
  await session.send("Input.dispatchKeyEvent", {
    code,
    key,
    type: "keyUp",
    windowsVirtualKeyCode: vk,
  });
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 480, width: 360 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    await page.evaluate(async (COUNT) => {
      const routerModule = "/src/web/ui/dom/foregroundInput.ts";
      const { bindForegroundInput } = (await import(
        routerModule
      )) as typeof import("../../src/web/ui/dom/foregroundInput.ts");
      const downs: Down[] = [];
      const focused: number[] = [];
      const activations = Array.from({ length: COUNT }, () => 0);
      const clicks = Array.from({ length: COUNT }, () => 0);
      // Installed before the router, so it hears every keydown the router later owns.
      window.addEventListener(
        "keydown",
        (event) => downs.push({ code: event.code, repeat: event.repeat, trusted: event.isTrusted }),
        true,
      );
      const router = bindForegroundInput({}, document);
      const list = document.getElementById("list")!;
      const buttons = [...list.querySelectorAll("button")];
      for (const [index, button] of buttons.entries()) {
        button.addEventListener("focus", () => focused.push(index));
        button.addEventListener("click", () => {
          clicks[index]! += 1;
        });
      }
      // The last button is native: the browser's own click is its activation.
      const actions = buttons.map((element, index) => ({
        activate: () => {
          activations[index]! += 1;
        },
        available: () => true,
        element,
        ...(index === buttons.length - 1 ? { native: true as const } : {}),
      }));
      router.register({
        resolveKey: (target) => actions.find(({ element }) => element === target) ?? null,
        root: list,
      });
      Object.assign(window, { activations, clicks, downs, focused });
    }, COUNT);
    const session = await page.context().newCDPSession(page);
    const read = () =>
      page.evaluate(() => ({
        activations: [...(Reflect.get(window, "activations") as number[])],
        clicks: [...(Reflect.get(window, "clicks") as number[])],
        downs: (Reflect.get(window, "downs") as Down[]).splice(0),
        focused: (Reflect.get(window, "focused") as number[]).splice(0),
      }));
    const focus = async (index: number) => {
      await page.focus(`#b${index}`);
      await read();
    };

    await focus(0);
    await hold(session, ARROW_DOWN);
    const arrow = await read();
    await focus(0);
    await hold(session, KEY_S);
    const letter = await read();
    await focus(0);
    await hold(session, ENTER);
    await hold(session, KEY_E);
    const routed = await read();
    await focus(COUNT - 1);
    await hold(session, ENTER);
    const native = await read();
    console.log(
      JSON.stringify({ arrow, browser: browser.version(), letter, native, routed }, null, 1),
    );

    const repeats = (downs: readonly Down[], code: string) =>
      downs.filter((down) => down.code === code && down.trusted).map((down) => down.repeat);
    const held = [false, ...Array.from({ length: REPEATS }, () => true)];
    for (const [result, code] of [
      [arrow, ARROW_DOWN.code],
      [letter, KEY_S.code],
    ] as const) {
      assert.deepEqual(repeats(result.downs, code), held, `${code} sends trusted repeats`);
      // The press and each repeat move the focus one button down the list.
      assert.deepEqual(result.focused, [1, 2, 3, 4], `${code} held moves the focus each repeat`);
    }
    assert.deepEqual(repeats(routed.downs, ENTER.code), held, "Enter sends trusted repeats");
    assert.deepEqual(repeats(routed.downs, KEY_E.code), held, "E sends trusted repeats");
    assert.deepEqual(routed.focused, [], "Held activation keys keep the focus");
    assert.deepEqual(routed.activations, [2, 0, 0, 0, 0], "Held Enter and E activate once each");
    assert.deepEqual(native.clicks, [0, 0, 0, 0, 1], "A held Enter clicks a native button once");
    assert.deepEqual(native.activations, [2, 0, 0, 0, 0], "Native activation is its own click");
    console.log("PASS foreground key repeat: 5 cases");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
