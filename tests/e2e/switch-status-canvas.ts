// Run in the stock Playwright container.
// Each capture depends on the previous interaction with the same switch.
/* eslint-disable no-await-in-loop */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";

import { chromium } from "playwright-core";
import { createServer } from "vite";

assert(existsSync("/.dockerenv"));
const server = await createServer({
  configFile: false,
  envDir: false,
  server: { host: "127.0.0.1", watch: null, ws: false },
});
try {
  await server.listen();
  const origin = server.resolvedUrls!.local[0]!;
  const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"], channel: "chromium" });
  try {
    for (const [ratio, turn, unit, forced] of [
      [1, 0, 1, false],
      [3, 0, 67 / 60, false],
      [1.25, 0, 1, false],
      [2, 0, 1, true],
      [2, 90, 13 / 12, false],
      [2, -90, 8 / 9, true],
    ] as const) {
      const page = await browser.newPage({
        deviceScaleFactor: ratio,
        forcedColors: forced ? "active" : "none",
        viewport: { height: 450, width: 450 },
      });
      await page.route(origin, (route) =>
        route.fulfill({
          body: `<!doctype html>
          <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
          <link rel="stylesheet" href="/src/web/ui/dom/controls/formRow.css?direct">
          <style>
          body { margin:0; width:450px; height:450px; transform-origin:center;
                 transform:rotate(${turn}deg); color:#000; background:#fff; }
          main { position:absolute; width:260px; left:70px; --ui-unit:${unit}; }
          main canvas { display:block; }
          .ui-form-row-state { font: ${16 * unit}px/${20 * unit}px sans-serif; }
          .ui-switch:not([data-ui-switch-glyph]) { background: #000; forced-color-adjust:none; }
          .ui-form-row:focus-visible { outline:2px solid currentColor; }
          </style><main></main>`,
          contentType: "text/html",
        }),
      );
      await page.goto(origin);
      const row = await page.evaluateHandle(
        async ({ forced, ratio, turn, unit }) => {
          const path = "/src/web/ui/dom/controls/formRow.ts";
          const { createFormRow, createFormRows, createSwitchGlyph, pixelAlignedSwitchTrackEnd } =
            (await import(path)) as typeof import("../../src/web/ui/dom/controls/formRow.ts");
          let checked = false;
          let edge: number | undefined;
          let useAlignedEdge = false;
          const list = createFormRows(document, {
            columnGap: 8,
            height: 80,
            switch: { height: 16, width: 32 },
            value: { gap: 8, state: turn === 90 ? "end" : "center", track: 48 },
          });
          const activate = () => {
            checked = !checked;
            row.refresh();
          };
          const row = createFormRow(document, {
            getAction: () => ({ activate }),
            getState: () => ({ checked, value: checked ? "On" : "Off" }),
            label: "Sound",
            rule: { holdMs: 500, slopPx: 5 },
            switch: true,
            ...(ratio === 3 || (turn === 0 && forced)
              ? { switchGlyph: createSwitchGlyph(document) }
              : {}),
            switchStatusCanvas: {
              trackPaintEnd(context) {
                if (
                  context.checked !== checked ||
                  context.forcedColors !== forced ||
                  context.disabled
                ) {
                  throw new Error("Unexpected switch paint context");
                }
                return useAlignedEdge ? pixelAlignedSwitchTrackEnd(context) : edge;
              },
            },
          });
          list.element.append(row.element);
          document.querySelector("main")!.append(list.element);
          if (turn === 90) {
            const project = (edge: number) => Math.round(edge * unit);
            list.place({ project: { x: project, y: project }, width: 220 }, [row]);
          }
          return {
            row,
            setEdge: (next?: number, aligned = false) => {
              edge = next;
              useAlignedEdge = aligned;
            },
          };
        },
        { forced, ratio, turn, unit },
      );
      const button = page.getByRole("switch", { name: "Sound" });
      await page.keyboard.press("Tab");
      assert(await button.evaluate((el) => el.matches(":focus-visible")));
      await button.blur();
      for (const phase of [0, 0.25, 0.5, 0.75]) {
        await page.locator("main").evaluate((el, top) => {
          el.style.top = `${80 + top}px`;
          el.style.left = `${70 + top}px`;
          el.querySelector<HTMLElement>(".ui-form-row-state")!.style.fontWeight =
            top > 0 ? "700" : "400";
        }, phase / ratio);
        for (const key of ["Space", "Enter"]) {
          await button.focus();
          await page.keyboard.press(key);
          assert.equal(await button.getAttribute("aria-checked"), String(key === "Space"));
          await button.blur();
          await row.evaluate(({ row, setEdge }) => {
            setEdge();
            if (
              row.refreshSwitchStatusCanvas!() ||
              getComputedStyle(row.state).visibility !== "visible"
            ) {
              throw new Error("Missing edge must keep native text visible");
            }
          });
          const statusCanvas = page.locator(".ui-form-switch-status-canvas");
          assert.equal(await statusCanvas.boundingBox(), null);
          const original = await button.boundingBox();
          const scan = async (part: "track" | "state") => {
            const png = (await page.screenshot({ scale: "device" })).toString("base64");
            return page.evaluate(
              async ({ part, png, ratio, turn }) => {
                const image = new Image();
                image.src = `data:image/png;base64,${png}`;
                await image.decode();
                const canvas = document.createElement("canvas");
                canvas.width = image.width;
                canvas.height = image.height;
                const context = canvas.getContext("2d")!;
                context.drawImage(image, 0, 0);
                const data = context.getImageData(0, 0, image.width, image.height).data;
                const track = document.querySelector(".ui-switch")!.getBoundingClientRect();
                const status = document
                  .querySelector(".ui-form-switch-status-canvas")!
                  .getBoundingClientRect();
                const box = part === "track" ? track : status;
                let first = Infinity;
                let last = -Infinity;
                for (
                  let y = Math.floor((box.top - 1) * ratio);
                  y < Math.ceil((box.bottom + 1) * ratio);
                  y++
                ) {
                  for (
                    let x = Math.floor((box.left - 1) * ratio);
                    x < Math.ceil((box.right + 1) * ratio);
                    x++
                  ) {
                    if (data[(y * image.width + x) * 4]! >= 255) {
                      continue;
                    }
                    const block = turn === 90 ? -x - 1 : turn === -90 ? x : y;
                    first = Math.min(first, block);
                    last = Math.max(last, block + 1);
                  }
                }
                return { box: box.toJSON(), first, last };
              },
              { part, png, ratio, turn },
            );
          };
          const { last } = await scan("track");
          assert(Number.isFinite(last));
          const runtimeEdge = turn === 0 && forced && phase === 0;
          assert(
            await row.evaluate(
              ({ row, setEdge }, { edge, runtimeEdge }) => {
                setEdge(runtimeEdge ? undefined : edge, runtimeEdge);
                return row.refreshSwitchStatusCanvas!();
              },
              { edge: last, runtimeEdge },
            ),
            JSON.stringify({ key, phase, ratio, turn }),
          );
          assert(await statusCanvas.boundingBox());
          const { box, first } = await scan("state");
          console.log(
            JSON.stringify({
              box,
              first,
              forced,
              gap: first - last,
              key,
              last,
              phase,
              ratio,
              runtimeEdge,
              turn,
              unit,
            }),
          );
          assert.equal(
            first - last,
            Math.round(8 * unit * ratio),
            JSON.stringify({ key, phase, ratio, turn }),
          );
          assert.deepEqual(await button.boundingBox(), original);
          assert(
            await button.evaluate((el) => {
              const rect = el.getBoundingClientRect();
              return (
                document.elementFromPoint(rect.left + 2, rect.top + 2)?.closest("button") === el
              );
            }),
          );
        }
      }
      await button.click({ position: { x: 2, y: 2 } });
      assert.equal(await button.getAttribute("aria-checked"), "true");
      await row.evaluate(({ row, setEdge }) => {
        setEdge(Number.MAX_SAFE_INTEGER);
        if (
          row.refreshSwitchStatusCanvas!() ||
          getComputedStyle(row.state).visibility !== "visible"
        ) {
          throw new Error("Out-of-row paint must keep native text visible");
        }
        row.dispose();
      });
      assert.equal(await page.locator(".ui-form-switch-status-canvas").count(), 0);
      assert.equal(
        await page.locator(".ui-form-row-state").evaluate((el) => getComputedStyle(el).visibility),
        "visible",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
