import assert from "node:assert/strict";

import { chromium } from "playwright-core";
import { createServer } from "vite";

import type { ModalInputScope } from "../../src/input/modalInput.ts";

export async function checkModalTouch(): Promise<void> {
  const server = await createServer({
    configFile: false,
    envDir: false,
    server: { host: "127.0.0.1", watch: null, ws: false },
  });
  try {
    await server.listen();
    const browser = await chromium.launch({
      args: ["--disable-dev-shm-usage"],
      channel: "chromium",
    });
    try {
      const page = await browser.newPage({ hasTouch: true, viewport: { height: 400, width: 400 } });
      const origin = server.resolvedUrls!.local[0]!;
      await page.route(origin, (route) =>
        route.fulfill({
          body: `<!doctype html>
            <style>button, #backdrop { position: absolute; inset: 0; touch-action: manipulation; }</style>
            <main><button id="continue">Continue</button></main>`,
          contentType: "text/html",
        }),
      );
      await page.goto(origin);
      const fixture = await page.evaluateHandle(async () => {
        const guardPath = "/src/web/ui/dom/domPress.ts";
        const gatePath = "/src/input/modalInput.ts";
        const actionPath = "/src/web/ui/dom/controls/actionRoot.ts";
        const { createActionRoot } = (await import(
          actionPath
        )) as typeof import("../../src/web/ui/dom/controls/actionRoot.ts");
        const { listenOutsideTaps } = (await import(
          guardPath
        )) as typeof import("../../src/web/ui/dom/domPress.ts");
        const { createModalInputGate } = (await import(
          gatePath
        )) as typeof import("../../src/input/modalInput.ts");
        const gate = createModalInputGate();
        const button = document.querySelector<HTMLButtonElement>("#continue")!;
        let count = 0;
        let mouseDowns = 0;
        button.addEventListener("mousedown", () => mouseDowns++);
        const context = { current: () => true, holdMs: 500, slopPx: () => 8 };
        const parent = button.parentElement!;
        const parentGate = createModalInputGate();
        let parentScope: ModalInputScope | undefined;
        const activeParent = () => parentScope ?? parentGate;
        const actions = createActionRoot(
          {
            ...context,
            guard: {
              gate: {
                accepts: () => activeParent().accepts(),
                capture: () => activeParent().capture(),
              },
            },
          },
          parent,
        );
        actions.bind({ activate: () => count++, available: () => true }, button);
        return {
          counts: () => ({ count, mouseDowns }),
          openParentChange(replace: boolean) {
            const modal = document.createElement("section");
            const target = document.createElement("button");
            target.id = "backdrop";
            modal.append(target);
            const stableGate = createModalInputGate();
            const nested = createActionRoot({ ...context, guard: { gate: stableGate } }, modal);
            // Register detached, then attach under the independently guarded parent.
            parent.append(modal);
            parentScope = replace ? parentGate.open() : undefined;
            // The parent guard follows the current scope via its gate. An epoch change alone
            // is enough to invalidate the captured press even when the child stays connected.
            target.addEventListener(
              "pointerup",
              () => {
                const previous = parentScope;
                parentScope = parentGate.open();
                previous?.close();
                target.remove();
              },
              { once: true },
            );
            return () => {
              parentScope?.close();
              parentScope = undefined;
              nested.dispose();
              modal.remove();
            };
          },
          open(backdrop: boolean) {
            const modal = document.createElement("div");
            const target = document.createElement(backdrop ? "div" : "button");
            target.id = "backdrop";
            modal.append(target);
            const scope = gate.open();
            const nested = createActionRoot({ ...context, guard: { gate: scope } }, modal);
            let stopOutside: (() => void) | undefined;
            const close = () => {
              scope.close();
              nested.dispose();
              stopOutside?.();
              modal.remove();
            };
            if (backdrop) {
              target.style.setProperty("--ui-unit", "1");
              stopOutside = listenOutsideTaps({ gate: scope }, 10, close, target);
            } else {
              target.addEventListener("pointerup", close, { once: true });
            }
            parent.append(modal);
          },
        };
      });
      await fixture.evaluate((value) => value.open(false));
      await page.touchscreen.tap(100, 100);
      assert.equal(await page.locator("#backdrop").count(), 0);
      const closeCounts = await fixture.evaluate((value) => value.counts());
      await fixture.evaluate((value) => value.open(true));
      await page.touchscreen.tap(100, 100);
      assert.equal(await page.locator("#backdrop").count(), 0);
      const backdropCounts = await fixture.evaluate((value) => value.counts());
      assert.deepEqual(
        { closeCounts, backdropCounts },
        {
          closeCounts: { count: 0, mouseDowns: 0 },
          backdropCounts: { count: 0, mouseDowns: 0 },
        },
      );
      const removeOpened = await fixture.evaluateHandle((value) => value.openParentChange(false));
      await page.touchscreen.tap(100, 100);
      const parentOpenCounts = await fixture.evaluate((value) => value.counts());
      await removeOpened.evaluate((remove) => remove());
      const removeReplaced = await fixture.evaluateHandle((value) => value.openParentChange(true));
      await page.touchscreen.tap(100, 100);
      const parentReplaceCounts = await fixture.evaluate((value) => value.counts());
      await removeReplaced.evaluate((remove) => remove());
      assert.deepEqual(
        { parentOpenCounts, parentReplaceCounts },
        {
          parentOpenCounts: { count: 0, mouseDowns: 0 },
          parentReplaceCounts: { count: 0, mouseDowns: 0 },
        },
      );
      await page.touchscreen.tap(100, 100);
      await page.mouse.click(100, 100);
      await page.locator("#continue").focus();
      await page.keyboard.press("Enter");
      assert.deepEqual(await fixture.evaluate((value) => value.counts()), {
        count: 3,
        mouseDowns: 2,
      });
      console.log("PASS native modal touch dismissal and fresh touch, mouse and keyboard");
    } finally {
      await browser.close();
    }
  } finally {
    await server.close();
  }
}
