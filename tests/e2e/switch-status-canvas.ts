// Run in the stock Playwright container.
// Each capture depends on the preceding interaction with the same switch.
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
    for (const [ratio, turn, unit, forced, art, layoutScale] of [
      [1, 0, 1, false, false, 1],
      [1.25, 0, 1, false, false, 1],
      [3, 0, 67 / 60, false, false, 1],
      [3, 0, 67 / 60, true, false, 1],
      [2, 90, 13 / 12, false, true, 1],
      [2, -90, 8 / 9, true, true, 1],
      [2.625, 0, 1.0916666666666666, false, true, 8 / 21],
      [3, -90, 1.1, false, true, 1 / 3],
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
          main { position:absolute; width:260px; left:70px; --ui-unit:${unit};
                 transform-origin:0 0; transform:scale(${layoutScale}); }
          main canvas { display:block; }
          .ui-form-row { --ui-switch-track:#384b5a; --ui-switch-track-on:#1b6536; }
          .ui-form-row-state { font: ${16 * unit}px/${20 * unit}px sans-serif; }
          .ui-form-row:focus-visible { outline:2px solid currentColor; }
          </style><main></main>`,
          contentType: "text/html",
        }),
      );
      await page.goto(origin);
      const row = await page.evaluateHandle(
        async ({ art, forced, layoutScale, turn, unit }) => {
          const path = "/src/web/ui/dom/controls/formRow.ts";
          const { createFormRow, createFormRows, createSwitchGlyph } = (await import(
            path
          )) as typeof import("../../src/web/ui/dom/controls/formRow.ts");
          const off = new Image();
          const on = new Image();
          const urls = [off, on].map(
            (_, i) =>
              `data:image/svg+xml,${encodeURIComponent(
                `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16">
              <rect x="0.5" y="0.5" width="31" height="14" rx="7" fill="${i ? "#074a5d" : "#252836"}"/>
              <circle cx="${i ? 23 : 9}" cy="7.5" r="5" fill="#d9d9d9"/>
              </svg>`,
              )}`,
          );
          let checked = false;
          let disabled = false;
          let paper: string | undefined;
          let paints = 0;
          const list = createFormRows(document, {
            columnGap: 8,
            height: layoutScale === 1 ? 80 : 160,
            switch: { height: 16, width: 32 },
            value: {
              gap: 8,
              state: turn === 90 || layoutScale !== 1 ? "end" : "center",
              track: 48,
            },
          });
          const activate = () => {
            checked = !checked;
            row.refresh();
          };
          const row = createFormRow(document, {
            getAction: () => ({ activate }),
            getState: () => ({
              checked,
              ...(disabled ? { availability: { kind: "disabled" as const } } : {}),
              value: checked ? "On" : "Off",
            }),
            label: "Sound",
            pressDip: 1,
            rule: { holdMs: 500, slopPx: 5 },
            switch: true,
            ...(art ? {} : { switchGlyph: createSwitchGlyph(document) }),
            switchStatusCanvas: {
              backdrop(state) {
                paints++;
                if (state.checked !== checked || state.forcedColors !== forced) {
                  throw new Error("Unexpected switch paint state");
                }
                row.element.toggleAttribute("data-fixture-pressed", state.pressed);
                row.element.toggleAttribute("data-fixture-focused", state.focused);
                row.element.toggleAttribute("data-fixture-disabled", state.disabled);
                return paper;
              },
              ...(art
                ? { trackImage: (state: { checked: boolean }) => (state.checked ? on : off) }
                : {}),
            },
          });
          if (layoutScale !== 1) {
            // A transparent text carrier can sit beyond the row without moving the switch.
            Object.assign(row.state.style, {
              left: "calc(100% + 16px)",
              opacity: "0",
              position: "absolute",
              top: "0px",
            });
          }
          if (art) {
            row.element.style.setProperty("--ui-switch-off-image", `url("${urls[0]}")`);
            row.element.style.setProperty("--ui-switch-on-image", `url("${urls[1]}")`);
          }
          list.element.append(row.element);
          document.querySelector("main")!.append(list.element);
          if (turn === 90) {
            const project = (edge: number) => Math.round(edge * unit);
            list.place({ project: { x: project, y: project }, width: 220 }, [row]);
          }
          return {
            breakArt() {
              on.src = "data:image/svg+xml,invalid";
            },
            loadArt() {
              off.src = urls[0]!;
              on.src = urls[1]!;
            },
            async probeLayoutTiming() {
              const main = document.querySelector("main")!;
              const canvas = row.element.querySelector("canvas")!;
              let hiddenChanges = 0;
              const visibility = new MutationObserver((records) => {
                hiddenChanges += records.length;
              });
              visibility.observe(canvas, { attributeFilter: ["hidden"] });
              const identity = (edge: number) => edge;
              const place = () =>
                list.place({ project: { x: identity, y: identity }, width: 220 }, [row]);
              place();
              if (!row.refreshSwitchStatusCanvas!()) {
                throw new Error("Initial placed switch did not paint");
              }
              const batch = async (name: string, explicit = false) => {
                const before = paints;
                const canvasLeft = canvas.getBoundingClientRect().left;
                place();
                row.setInkSpacing({ controlStateInsetPx: 1 });
                main.style.left = `${Number.parseFloat(getComputedStyle(main).left) + 4}px`;
                place();
                row.setInkSpacing({ controlStateInsetPx: 0 });
                if (paints !== before) {
                  throw new Error(`${name} painted during a synchronous layout batch`);
                }
                if (explicit && !row.refreshSwitchStatusCanvas!()) {
                  throw new Error("Explicit placement refresh failed");
                }
                await Promise.resolve();
                if (
                  paints !== before + 1 ||
                  getComputedStyle(canvas).display === "none" ||
                  canvas.getBoundingClientRect().left !== canvasLeft + 4
                ) {
                  throw new Error(
                    `${name} did not paint the final placement once at its microtask checkpoint`,
                  );
                }
              };
              await batch("task");
              await new Promise<void>((resolve, reject) => {
                requestAnimationFrame(() => void batch("animation callback").then(resolve, reject));
              });
              await new Promise<void>((resolve, reject) => {
                const resize = new ResizeObserver(() => {
                  resize.disconnect();
                  void batch("ResizeObserver").then(resolve, reject);
                });
                resize.observe(main);
              });
              await batch("explicit refresh", true);
              const nextFrame = () =>
                new Promise<void>((resolve) => {
                  requestAnimationFrame(() => resolve());
                });
              await nextFrame();
              await nextFrame();
              const settled = paints;
              await nextFrame();
              await nextFrame();
              if (paints !== settled) {
                throw new Error("Canvas updates kept scheduling after layout settled");
              }
              paper = "transparent";
              place();
              await Promise.resolve();
              if (
                getComputedStyle(canvas).display !== "none" ||
                getComputedStyle(row.state).visibility !== "visible" ||
                getComputedStyle(row.switch!).opacity !== "1"
              ) {
                throw new Error("Invalid placement must restore native switch paint");
              }
              if (hiddenChanges + visibility.takeRecords().length !== 0) {
                throw new Error("Decorative canvas visibility must not trigger hidden refits");
              }
              visibility.disconnect();
              const beforeDispose = paints;
              // Disposal invalidates a pending placement microtask as well as any frame.
              place();
              row.dispose();
              await Promise.resolve();
              await nextFrame();
              if (paints !== beforeDispose || canvas.isConnected) {
                throw new Error("Disposed row painted a pending placement");
              }
            },
            row,
            setDisabled(value: boolean) {
              disabled = value;
              row.refresh();
            },
            setPaper(value: string | undefined) {
              paper = value;
            },
          };
        },
        { art, forced, layoutScale, turn, unit },
      );
      const button = page.getByRole("switch", { name: "Sound" });
      const canvas = page.locator(".ui-form-switch-status-canvas");
      await page.keyboard.press("Tab");
      assert(await button.evaluate((el) => el.matches(":focus-visible")));
      await button.blur();
      const initialBox = await button.boundingBox();
      assert.equal(await canvas.boundingBox(), null);

      if (art) {
        assert.equal(
          await row.evaluate(({ row, setPaper }) => {
            setPaper("#fff");
            return row.refreshSwitchStatusCanvas!();
          }),
          false,
        );
        assert.equal(await canvas.boundingBox(), null);
        await row.evaluate(({ loadArt }) => loadArt());
        await canvas.waitFor({ state: "visible" });
      }

      for (const phase of [0, 0.25, 0.5, 0.75]) {
        await page.locator("main").evaluate((el, position) => {
          el.style.top = `${80 + position}px`;
          el.style.left = `${70 + position}px`;
          el.querySelector<HTMLElement>(".ui-form-row-state")!.style.fontWeight =
            position > 0 ? "700" : "400";
        }, phase / ratio);
        for (const key of ["Space", "Enter"]) {
          await button.focus();
          await page.keyboard.press(key);
          assert.equal(await button.getAttribute("aria-checked"), String(key === "Space"));
          await button.blur();
          const before = await button.boundingBox();
          const painted = await row.evaluate(({ row, setPaper }) => {
            setPaper("#fff");
            return row.refreshSwitchStatusCanvas!();
          });
          assert(painted, JSON.stringify({ art, forced, key, layoutScale, phase, ratio, turn }));
          assert.deepEqual(await button.boundingBox(), before);
          assert(
            await button.evaluate((el) => {
              const rect = el.getBoundingClientRect();
              return (
                document.elementFromPoint(rect.left + 2, rect.top + 2)?.closest("button") === el
              );
            }),
          );
          const png = (await page.screenshot({ scale: "device" })).toString("base64");
          const { gap, trackColour } = await page.evaluate(
            async ({ art, checked, png, ratio, turn }) => {
              const image = new Image();
              image.src = `data:image/png;base64,${png}`;
              await image.decode();
              const raster = document.createElement("canvas");
              raster.width = image.width;
              raster.height = image.height;
              const context = raster.getContext("2d")!;
              context.drawImage(image, 0, 0);
              const data = context.getImageData(0, 0, image.width, image.height).data;
              const track = document.querySelector(".ui-switch")!.getBoundingClientRect();
              const box = document
                .querySelector(".ui-form-switch-status-canvas")!
                .getBoundingClientRect();
              const trailing =
                turn === 90 ? -track.left : turn === -90 ? track.right : track.bottom;
              const split = Math.round(trailing * ratio) + 3;
              const fill = art
                ? checked
                  ? "#074a5d"
                  : "#252836"
                : getComputedStyle(
                    document.querySelector(
                      `[data-ui-switch-state="${checked ? "on" : "off"}"] rect`,
                    )!,
                  ).fill;
              context.fillStyle = "#fff";
              context.fillRect(0, 0, 1, 1);
              context.fillStyle = fill;
              context.fillRect(0, 0, 1, 1);
              const expected = context.getImageData(0, 0, 1, 1).data.subarray(0, 3);
              let end = -Infinity;
              let start = Infinity;
              let trackColour = false;
              for (let y = Math.floor(box.top * ratio); y < Math.ceil(box.bottom * ratio); y++) {
                for (let x = Math.floor(box.left * ratio); x < Math.ceil(box.right * ratio); x++) {
                  const i = (y * image.width + x) * 4;
                  if (Math.min(data[i]!, data[i + 1]!, data[i + 2]!) >= 239) {
                    continue;
                  }
                  const block = turn === 90 ? -x - 1 : turn === -90 ? x : y;
                  if (block < split) {
                    end = Math.max(end, block + 1);
                    trackColour ||= expected.every(
                      (channel, index) => Math.abs(data[i + index]! - channel) <= 1,
                    );
                  } else {
                    start = Math.min(start, block);
                  }
                }
              }
              return { gap: start - end, trackColour };
            },
            { art, checked: key === "Space", png, ratio, turn },
          );
          assert(trackColour, "The paired track keeps its selected art colour");
          console.log(
            JSON.stringify({ art, forced, gap, key, layoutScale, phase, ratio, turn, unit }),
          );
          assert.equal(
            gap,
            Math.round(8 * unit * ratio),
            JSON.stringify({ art, forced, key, layoutScale, phase, ratio, turn }),
          );
        }
      }

      await button.focus();
      await row.evaluate(({ row }) => {
        row.setPressed(true);
        if (!row.refreshSwitchStatusCanvas!()) {
          throw new Error("Pressed switch fell back");
        }
      });
      assert.equal(await button.getAttribute("data-fixture-pressed"), "");
      assert.equal(await button.getAttribute("data-fixture-focused"), "");
      await row.evaluate(({ row }) => row.setPressed(false));
      await button.click({ position: { x: 2, y: 2 } });
      assert.equal(await button.getAttribute("aria-checked"), "true");

      await row.evaluate(({ row, setDisabled }) => {
        setDisabled(true);
        if (
          !row.refreshSwitchStatusCanvas!() ||
          !row.element.hasAttribute("data-fixture-disabled")
        ) {
          throw new Error("Disabled appearance did not refresh");
        }
        setDisabled(false);
      });
      if (art) {
        await row.evaluate(({ breakArt }) => breakArt());
        await canvas.waitFor({ state: "hidden" });
      }
      if (ratio === 1) {
        await row.evaluate(({ probeLayoutTiming }) => probeLayoutTiming());
        console.log("PASS placement coalesces from a task, animation callback and ResizeObserver");
        assert.equal(await canvas.count(), 0);
        await page.close();
        continue;
      }
      await row.evaluate(({ row, setPaper }) => {
        setPaper("transparent");
        if (
          row.refreshSwitchStatusCanvas!() ||
          getComputedStyle(row.state).visibility !== "visible" ||
          getComputedStyle(row.switch!).opacity !== "1"
        ) {
          throw new Error("An unknown backdrop must restore both native paints");
        }
        row.dispose();
        if (row.refreshSwitchStatusCanvas!()) {
          throw new Error("Disposed switch repainted");
        }
      });
      assert.equal(await canvas.count(), 0);
      assert(initialBox);
      await page.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
