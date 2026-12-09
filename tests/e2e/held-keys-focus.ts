// Run node tests/e2e/held-keys-focus.ts in the stock Playwright container. Trusted CDP key events
// hold gameplay keys (createHeldKeys, bindHeldKeys) with admission { activators: "reject" } and
// focusAdmission {}: a held key stays held, its repeats prevented, while Tab moves the focus to a
// button, and a key pressed on that button activates it and is not held. With the default focus
// rule the same Tab releases the key.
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
  readonly prevented: boolean;
  readonly repeat: boolean;
}

interface State {
  readonly clicks: number;
  readonly downs: readonly Down[];
  readonly focus: string;
  readonly held: readonly string[];
  readonly pressed: readonly string[];
}

const KEY_W: Key = { code: "KeyW", key: "w", text: "w", vk: 87 };
const SPACE: Key = { code: "Space", key: " ", text: " ", vk: 32 };
const TAB: Key = { code: "Tab", key: "Tab", vk: 9 };
const markup = `<!doctype html>
  <div id="play" tabindex="0" style="width: 200px; height: 100px">play</div>
  <button id="use">Use</button>`;

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});

async function key(session: CDPSession, type: "down" | "repeat" | "up", pressed: Key) {
  const { code, text, vk } = pressed;
  await session.send("Input.dispatchKeyEvent", {
    code,
    key: pressed.key,
    windowsVirtualKeyCode: vk,
    ...(type === "up"
      ? { type: "keyUp" }
      : {
          autoRepeat: type === "repeat",
          type: text === undefined ? "rawKeyDown" : "keyDown",
          ...(text === undefined ? {} : { text, unmodifiedText: text }),
        }),
  });
}

try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    const page = await browser.newPage({ viewport: { height: 360, width: 720 } });
    await page.route(origin, (route) => route.fulfill({ body: markup, contentType: "text/html" }));
    await page.goto(origin);
    // Binds held W and Space, with focusAdmission {} when split, and records each key down after
    // the binding has read it.
    const bind = (split: boolean) =>
      page.evaluate(async (split) => {
        const pureModule = "/src/input/heldKeys.ts";
        const domModule = "/src/web/ui/dom/heldKeys.ts";
        const { createHeldKeys } = (await import(
          pureModule
        )) as typeof import("../../src/input/heldKeys.ts");
        const { bindHeldKeys } = (await import(
          domModule
        )) as typeof import("../../src/web/ui/dom/heldKeys.ts");
        (Reflect.get(window, "unbind") as (() => void) | undefined)?.();
        const downs: Down[] = [];
        const pressed: string[] = [];
        const button = document.getElementById("use")!;
        let clicks = 0;
        button.onclick = () => {
          clicks += 1;
        };
        const keys = createHeldKeys({
          admission: { activators: "reject" },
          codes: new Set(["KeyW", "Space"]),
          ...(split ? { focusAdmission: {} } : {}),
        });
        const unbind = bindHeldKeys(
          { press: (event) => pressed.push(event.code), view: window },
          keys,
        );
        const record = (event: KeyboardEvent) =>
          downs.push({ code: event.code, prevented: event.defaultPrevented, repeat: event.repeat });
        window.addEventListener("keydown", record);
        const read = (): State => {
          const state = {
            clicks,
            downs: downs.splice(0),
            focus: document.activeElement?.id ?? "",
            held: [...keys.held],
            pressed: pressed.splice(0),
          };
          clicks = 0;
          return state;
        };
        Object.assign(window, {
          read,
          unbind: () => {
            unbind();
            window.removeEventListener("keydown", record);
          },
        });
      }, split);
    const read = () => page.evaluate(() => (Reflect.get(window, "read") as () => State)());
    const session = await page.context().newCDPSession(page);

    await bind(true);
    await page.focus("#play");
    await key(session, "down", KEY_W);
    await key(session, "down", TAB);
    await key(session, "up", TAB);
    const tabbed = await read();
    await key(session, "repeat", KEY_W);
    const repeated = await read();
    await key(session, "down", SPACE);
    await key(session, "up", SPACE);
    const activated = await read();
    await key(session, "up", KEY_W);
    const released = await read();

    // Space held on play continues its press on the button: its repeats and release do not
    // activate it.
    await page.focus("#play");
    await key(session, "down", SPACE);
    await key(session, "down", TAB);
    await key(session, "up", TAB);
    await key(session, "repeat", SPACE);
    await key(session, "repeat", SPACE);
    await key(session, "up", SPACE);
    const spaceHeld = await read();

    await bind(false);
    await page.focus("#play");
    await key(session, "down", KEY_W);
    await key(session, "down", TAB);
    await key(session, "up", TAB);
    const joined = await read();
    await key(session, "up", KEY_W);
    console.log(
      JSON.stringify(
        { activated, browser: browser.version(), joined, released, repeated, spaceHeld, tabbed },
        null,
        1,
      ),
    );

    assert.equal(tabbed.focus, "use", "Tab moves the focus to the button");
    assert.deepEqual(tabbed.held, ["KeyW"], "the held key survives the focus move");
    assert.deepEqual(tabbed.pressed, ["KeyW"], "press runs once for the first press");
    assert.deepEqual(
      repeated.downs,
      [{ code: "KeyW", prevented: true, repeat: true }],
      "the held key's repeat on the button is part of its press",
    );
    assert.deepEqual(activated.downs, [{ code: "Space", prevented: false, repeat: false }]);
    assert.equal(activated.clicks, 1, "Space pressed on the focused button activates it");
    assert.deepEqual(activated.held, ["KeyW"], "and is not held");
    assert.deepEqual(activated.pressed, []);
    assert.deepEqual(released.held, [], "key up releases the held key on the button");

    assert.deepEqual(spaceHeld.pressed, ["Space"]);
    assert.ok(
      spaceHeld.downs.filter(({ code }) => code === "Space").every(({ prevented }) => prevented),
      "each Space down of the held press is prevented",
    );
    assert.equal(spaceHeld.focus, "use");
    assert.equal(spaceHeld.clicks, 0, "the held Space never activates the button");

    assert.equal(joined.focus, "use");
    assert.deepEqual(joined.held, [], "the default focus rule releases the key on the button");
    console.log("PASS held keys focus: split focus rule, button press, held repeats, default");
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
