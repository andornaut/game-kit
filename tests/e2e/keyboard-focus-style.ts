// Run node tests/e2e/keyboard-focus-style.ts in the stock Playwright container.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { chromium, type Locator, type Page } from "playwright-core";
import { createServer } from "vite";

const markup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/crash/dom/crash.css?direct">
  <link rel="stylesheet" href="/theme.css">
  <main id="root">
    <div id="actions"></div>
    <div><section id="dialog" role="dialog" hidden></section></div>
  </main>`;
const theme = `
  body { background: #3e352b; color: #f1dba7; padding: 16px; }
  #root { --ui-unit: 1.5; --ui-button-gap: 12px; --ui-button-height: 32; --ui-button-min-width: 72;
    --ui-button-padding-x: 8; --ui-button-padding-y: 4;
    --ui-button-focus-fill: #f1dba7; --ui-button-focus-text: #3e352b; }
  #root > div:first-child { display: flex; gap: var(--ui-button-gap); }
  .ui-control-button { color: #f1dba7; background: #54442c; border: 3px solid #211b14;
    box-shadow: inset 0 -4px #35291a; }
  .ui-control-button:active { box-shadow: inset 0 4px #35291a; }
  .ui-control-button[aria-pressed=true] { background: #46645b; --ui-button-focus-fill: #a6c9b9; }
  .ui-control-button:disabled { opacity: .55; }
  .fixture-face-button { background: transparent; border: 0; padding: 0; }
  #selected svg { display: block; }
`;
// HUD discs at 4 px a unit, with an edge, ring and fill in plain colours to sample, and pagers
// outside any --ui-unit.
const partsMarkup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/ui.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/hudDisc.css?direct">
  <link rel="stylesheet" href="/parts.css">
  <main id="discs"></main>
  <div id="pagers"><div id="scaled-pager"></div></div>`;
const partsCss = `
  body { margin: 0; background: #000000; }
  #discs { display: flex; gap: 8px; padding: 8px; --ui-unit: 4; }
  #scaled-pager { --ui-unit: 2; }
  .fixture-disc { --ui-colour-frame: #ff0000; --ui-hud-disc-edge: 1; --ui-hud-disc-ring: 2;
    --ui-hud-disc-fill: #0000ff; --ui-hud-disc-ring-colour: #ffffff;
    --ui-hud-disc-focus-fill: #00ff00; --ui-hud-disc-pressed-fill: #ffff00; outline: none; }
  .fixture-zero { --ui-hud-disc-ring-inset: 0; }
  .fixture-inset { --ui-hud-disc-ring-inset: 1; }
  .fixture-rim { --ui-hud-disc-edge: 0; --ui-hud-disc-rim-inset: 1; --ui-hud-disc-rim: 1;
    --ui-hud-disc-ring-inset: 3; --ui-hud-disc-rim-colour: #ff00ff;
    --ui-hud-disc-focus-rim-colour: #00ffff; --ui-hud-disc-pressed-rim-colour: #ff8000; }
`;
// A close button in a theme root with distinct focus, pressed and disabled slots.
const closeMarkup = `<!doctype html>
  <link rel="stylesheet" href="/src/web/ui/dom/uiTheme.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/controls.css?direct">
  <link rel="stylesheet" href="/src/web/ui/dom/controls/closeButton.css?direct">
  <link rel="stylesheet" href="/close.css">
  <main id="close-root" data-ui-theme></main>`;
const closeCss = `
  #close-root { --ui-colour-text-primary: rgb(1, 2, 3);
    --ui-colour-button-focus-face: rgb(10, 20, 30); --ui-colour-button-focus-text: rgb(40, 50, 60);
    --ui-colour-button-pressed-face: rgb(70, 80, 90);
    --ui-colour-button-pressed-text: rgb(100, 110, 120);
    --ui-colour-button-disabled-text: rgb(9, 9, 9); padding: 8px; }
  #close { width: 32px; height: 32px; }
`;
const csp = "default-src 'self'; style-src 'self'; style-src-attr 'none'";
const hostCss = `
  body { margin: 0; }
  main { display: grid; height: 100dvh; place-items: center; }
  button { width: 1px !important; font-size: 1px !important;
  pointer-events: none !important; } button:focus-visible { outline: none !important; }`;

function control(locator: Locator) {
  return locator.evaluate((element) => {
    const { height, width, x, y } = element.getBoundingClientRect();
    const css = getComputedStyle(element);
    const face = element.querySelector(":scope > .ui-button-face");
    const icon = (face ?? element).querySelector(':scope > [aria-hidden="true"]');
    return {
      active: element.matches(":active"),
      all: (element as HTMLElement).style.getPropertyPriority("all"),
      background: css.backgroundColor,
      border: css.border,
      colour: css.color,
      decoration: css.textDecorationLine,
      faceFill: face ? getComputedStyle(face).backgroundColor : css.backgroundColor,
      focus: element.matches(":focus"),
      focusVisible: element.matches(":focus-visible"),
      font: css.fontSize,
      forcedAdjustment: (face ? getComputedStyle(face) : css).forcedColorAdjust,
      geometry: [x, y, width, height],
      iconOpacity: icon ? getComputedStyle(icon).opacity : null,
      opacity: css.opacity,
      outline: { colour: css.outlineColor, style: css.outlineStyle, width: css.outlineWidth },
      pointerEvents: css.pointerEvents,
      selected: element.getAttribute("aria-pressed") === "true",
      shadow: css.boxShadow,
    };
  });
}

function retryWidth(locator: Locator) {
  return locator.evaluate((button) => {
    const panel = button.parentElement!;
    const css = getComputedStyle(button);
    const panelCss = getComputedStyle(panel);
    const range = document.createRange();
    range.selectNodeContents(button);
    const { height, width, x } = button.getBoundingClientRect();
    return {
      buttonCentre: x + width / 2,
      edges: ["padding-left", "padding-right", "border-left-width", "border-right-width"].reduce(
        (total, property) => total + Number.parseFloat(css.getPropertyValue(property)),
        0,
      ),
      font: css.font,
      height,
      labelWidth: range.getBoundingClientRect().width,
      panelCentre: panel.getBoundingClientRect().x + panel.clientLeft + panel.clientWidth / 2,
      panelContentWidth:
        panel.clientWidth -
        Number.parseFloat(panelCss.paddingLeft) -
        Number.parseFloat(panelCss.paddingRight),
      panelHeight: panel.getBoundingClientRect().height,
      scrollable: panel.scrollHeight > panel.clientHeight,
      width,
    };
  });
}

const save = (page: Page, name: string) =>
  existsSync("/outputs") ? page.screenshot({ path: join("/outputs", `${name}.png`) }) : undefined;
const nextPaint = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(resolve);
        });
      }),
  );
const systemColour = (page: Page, name: string) =>
  page.evaluate((name) => {
    const sample = document.createElement("span");
    sample.style.color = name;
    document.body.append(sample);
    const colour = getComputedStyle(sample).color;
    sample.remove();
    return colour;
  }, name);

assert(existsSync("/.dockerenv"), "Run in the stock Playwright container.");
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
    const page = await browser.newPage({ hasTouch: true, viewport: { height: 520, width: 620 } });
    await page.route(origin, (route) =>
      route.fulfill({
        body: markup,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp },
      }),
    );
    await page.route(`${origin}theme.css`, (route) =>
      route.fulfill({ body: theme, contentType: "text/css" }),
    );
    await page.route(`${origin}emergency`, (route) =>
      route.fulfill({
        body: '<!doctype html><link rel="stylesheet" href="/host.css"><main></main>',
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp },
      }),
    );
    await page.route(`${origin}host.css`, (route) =>
      route.fulfill({ body: hostCss, contentType: "text/css" }),
    );
    await page.route(`${origin}parts`, (route) =>
      route.fulfill({
        body: partsMarkup,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp },
      }),
    );
    await page.route(`${origin}parts.css`, (route) =>
      route.fulfill({ body: partsCss, contentType: "text/css" }),
    );
    await page.goto(origin);
    await page.evaluate(async () => {
      const path = "/src/web/ui/dom/dialogs/modalLayer.ts";
      const { createModalLayer } = (await import(
        path
      )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
      const buttonPath = "/src/web/ui/dom/controls/button.ts";
      const { createButton } = (await import(
        buttonPath
      )) as typeof import("../../src/web/ui/dom/controls/button.ts");
      const holdPath = "/src/web/input/dom/holdActions.ts";
      const { bindHoldActions } = (await import(
        holdPath
      )) as typeof import("../../src/web/input/dom/holdActions.ts");
      const gatePath = "/src/input/modalInput.ts";
      const { createModalInputGate } = (await import(
        gatePath
      )) as typeof import("../../src/input/modalInput.ts");
      const root = document.querySelector<HTMLElement>("#root")!;
      const dialog = document.querySelector<HTMLElement>("#dialog")!;
      const actions = document.querySelector<HTMLElement>("#actions")!;
      const modal = createModalLayer(root);
      const views = new Map<Element, ReturnType<typeof createButton>>();
      const add = (
        parent: HTMLElement,
        id: string,
        options: Parameters<typeof createButton>[1],
      ) => {
        const view = createButton(document, options);
        view.element.id = id;
        parent.append(view.element);
        views.set(view.element, view);
        return view.element;
      };
      const rule = { holdMs: 180, slopPx: 8 };
      let dismiss: () => void;
      const cancel = add(dialog, "cancel", {
        appearance: { className: "fixture-face-button", face: {} },
        content: { kind: "text", label: "Cancel" },
        getAction: () => ({ activate: () => dismiss() }),
        rule,
      });
      const open = () => {
        dialog.hidden = false;
        const close = modal.open(
          { close: () => dismiss(), focus: cancel, isolation: "dialog" },
          dialog,
        );
        dismiss = () => {
          close();
          dialog.hidden = true;
        };
      };
      add(actions, "opener", {
        content: { kind: "text", label: "Open" },
        getAction: () => ({ activate: open }),
        rule,
      });
      let activations = 0;
      const svg = "http://www.w3.org/2000/svg";
      const icon = document.createElementNS(svg, "svg");
      icon.setAttribute("width", "72");
      icon.setAttribute("height", "32");
      const faceArt = document.createElementNS(svg, "path");
      faceArt.setAttribute("fill", "#18374d");
      faceArt.setAttribute("d", "M0 0h72v32H0z");
      const mark = document.createElementNS(svg, "path");
      mark.setAttribute("fill", "#f1dba7");
      mark.setAttribute("d", "M28 15h16v3H28z M34 9h4v15h-4z");
      icon.append(faceArt, mark);
      add(actions, "selected", {
        content: { icon, kind: "icon", name: "Selected" },
        getAction: () => ({
          activate: () => {
            root.dataset.activations = String(++activations);
          },
        }),
        getState: () => ({ selected: true, toggled: true }),
        rule,
      });
      add(actions, "disabled", {
        content: { kind: "text", label: "Disabled" },
        getAction: () => ({
          activate: () => {
            throw new Error("Disabled button activated");
          },
        }),
        getState: () => ({ availability: { kind: "disabled" } }),
        rule,
      });
      bindHoldActions(
        {
          guard: { gate: createModalInputGate() },
          resolve: (target) => {
            const button = target instanceof Element ? target.closest("button") : null;
            return button === null ? null : (views.get(button)?.holdAction() ?? null);
          },
        },
        root,
      );
    });
    const opener = page.locator("#opener");
    const cancel = page.locator("#cancel");
    const iconButton = page.getByRole("button", { name: "Selected" });
    const ordinary = await control(opener);
    const selected = await control(page.locator("#selected"));
    const disabled = await control(page.locator("#disabled"));
    await opener.click();
    const pointerCancel = await control(cancel);
    await cancel.click();
    const pointerReturn = await control(opener);
    await save(page, "shared-pointer-return");

    await page.keyboard.press("Tab");
    assert.equal(await page.locator(":focus").getAttribute("id"), "selected");
    const selectedFocused = await control(iconButton);
    await save(page, "shared-selected-icon-focus");
    await page.emulateMedia({ forcedColors: "active" });
    const forcedIcon = await control(iconButton);
    const highlight = await systemColour(page, "Highlight");
    const highlightText = await systemColour(page, "HighlightText");
    await save(page, "shared-selected-icon-forced-colours");
    await page.emulateMedia({ forcedColors: "none" });
    await page.keyboard.press("Tab");
    assert.equal(
      await page.locator("#disabled").evaluate((element) => element.matches(":focus")),
      false,
    );
    await page.keyboard.press("Tab");
    await page.keyboard.down("Space");
    const pressed = await control(opener);
    await page.keyboard.up("Space");
    const keyboardCancel = await control(cancel);
    await page.keyboard.press("Escape");
    const keyboardReturn = await control(opener);
    await save(page, "shared-keyboard-return");
    await page.emulateMedia({ forcedColors: "active" });
    const forcedShared = await control(opener);
    await save(page, "shared-forced-colours");
    await page.emulateMedia({ forcedColors: "none" });

    const point = (await iconButton.boundingBox())!;
    const x = point.x + point.width / 2;
    const y = point.y + point.height / 2;
    const root = page.locator("#root");
    await page.touchscreen.tap(x, y);
    assert.equal(await root.getAttribute("data-activations"), "1");
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { touchPoints: [{ x, y }], type: "touchStart" });
    await page.waitForFunction(
      () => document.querySelector("#root")?.getAttribute("data-activations") === "2",
    );
    await touch.send("Input.dispatchTouchEvent", { touchPoints: [], type: "touchEnd" });
    await nextPaint(page);
    assert.equal(await root.getAttribute("data-activations"), "2");
    await page.keyboard.press("ArrowRight");

    await page.evaluate(async () => {
      const path = "/src/web/crash/dom/crashScreen.ts";
      const { installCrashScreen } = (await import(
        path
      )) as typeof import("../../src/web/crash/dom/crashScreen.ts");
      installCrashScreen(
        {
          buildLabel: "Focus fixture",
          colours: {
            background: "#3e352b",
            buttonFace: "#edb763",
            buttonLip: "#ad7c3c",
            ink: "#211b14",
            text: "#f1dba7",
          },
          dev: true,
          words: {
            body: "An error interrupted play.",
            reload: "Reload",
            title: "Play interrupted",
          },
        },
        window,
      );
      window.dispatchEvent(new ErrorEvent("error", { error: new Error("Fixture crash") }));
    });
    const reload = page.getByRole("button", { name: "Reload" });
    const summary = page.locator(".crash-details summary");
    const crashButton = await control(reload);
    await save(page, "crash-keyboard-button");
    await page.keyboard.press("Shift+Tab");
    const crashSummary = await control(summary);
    const crashIdle = await control(reload);
    await save(page, "crash-keyboard-summary");
    await page.keyboard.press("Space");
    assert.equal(await page.locator(".crash-details").getAttribute("open"), "");
    await page.keyboard.press("Tab");
    assert((await control(page.getByRole("button", { name: "Copy" }))).focus);
    await summary.click();
    const pointerSummary = await control(summary);
    assert.equal(await page.locator(".crash-details").getAttribute("open"), null);
    await page.emulateMedia({ forcedColors: "active" });
    await page.keyboard.press("Tab");
    const forcedCrashButton = await control(reload);
    await save(page, "crash-button-forced-colours");
    await page.keyboard.press("Shift+Tab");
    const forcedSummary = await control(summary);
    await save(page, "crash-forced-colours");
    await page.emulateMedia({ forcedColors: "none" });

    const mountRetry = (mode: "numeric" | "content" | "default" | "unsupported" = "numeric") =>
      page.evaluate(async (mode) => {
        const path = "/src/web/progress/dom/loadingFailure.ts";
        const { mountLoadingFailure } = (await import(
          path
        )) as typeof import("../../src/web/progress/dom/loadingFailure.ts");
        const parent = document.querySelector("main")!;
        const supports = CSS.supports.bind(CSS);
        if (mode === "unsupported") {
          CSS.supports = (condition) =>
            condition === "selector(:focus-visible)" ? false : supports(condition);
        }
        const onRetry = () => {
          parent.dataset.retried = "yes";
        };
        const presentation = {
          action: {
            borderWidthPx: 3,
            heightPx: 48,
            highlightHeightPx: 1,
            paddingBottomPx: 4,
            paddingXPx: 12,
            shadeHeightPx: 4,
            widthPx: mode === "content" ? ("content" as const) : 128,
          },
          palette: {
            action: "#54442c",
            actionText: "#f1dba7",
            border: "#211b14",
            highlight: "#75603c",
            lip: "#35291a",
            panel: "#3e352b",
            shade: "#35291a",
            shadow: "#211b14",
            text: "#f1dba7",
          },
          panel: {
            bodyActionGapPx: 20,
            borderWidthPx: 2,
            lipHeightPx: 4,
            maxWidthPx: 328,
            paddingBottomPx: 16,
            paddingTopPx: 24,
            paddingXPx: 16,
            safeInsetPx: 12,
            shadowOffsetPx: 4,
            titleBodyGapPx: 12,
          },
          text: {
            action: { lineHeight: 1.25, sizePx: 16, weight: 700 },
            body: { lineHeight: 1.4, sizePx: 16, weight: 400 },
            title: { lineHeight: 1.25, sizePx: 20, weight: 700 },
          },
        };
        const themed =
          mode === "content" || mode === "numeric"
            ? mountLoadingFailure({ onRetry, presentation }, parent)
            : undefined;
        const view = themed ?? mountLoadingFailure({ onRetry }, parent);
        CSS.supports = supports;
        view.update({ attempt: 1, error: new Error("Fixture failure"), kind: "failed" });
        const modalPath = "/src/web/ui/dom/dialogs/modalLayer.ts";
        const { createModalLayer } = (await import(
          modalPath
        )) as typeof import("../../src/web/ui/dom/dialogs/modalLayer.ts");
        const modal = createModalLayer(parent);
        const retry = view.element.querySelector("button")!;
        let reset = retry.style.cssText;
        parent.addEventListener("fixture-palette", () => {
          themed?.setPresentation({
            ...presentation,
            palette: { ...presentation.palette, action: "#46645b", actionText: "#e9f4ed" },
          });
        });
        parent.addEventListener("fixture-open", () => {
          const dialog = document.createElement("section");
          parent.append(dialog);
          const close = modal.open(
            {
              close: () => {
                close();
                dialog.remove();
              },
              isolation: "dialog",
            },
            dialog,
          );
          reset = retry.style.cssText;
        });
        parent.addEventListener("fixture-dispose", () => {
          view.dispose();
          modal.dispose();
          parent.dataset.cleaned = JSON.stringify({
            connected: retry.isConnected,
            reset: retry.style.cssText === reset,
          });
        });
      }, mode);
    await page.goto(`${origin}emergency`);
    await mountRetry();
    const retry = page.getByRole("button", { name: "Retry" });
    const numeric = await retryWidth(retry);
    assert.equal(numeric.width, 128);
    const pressRetry = async (capture?: string) => {
      const box = (await retry.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await nextPaint(page);
      const down = await control(retry);
      if (capture !== undefined) {
        await save(page, capture);
      }
      await page.mouse.move(1, 1);
      await page.mouse.up();
      await nextPaint(page);
      return down;
    };
    const checkPointerPress = async (capture: string) => {
      const down = await pressRetry(capture);
      const up = await control(retry);
      assert(up.focus && !up.focusVisible && up.outline.style === "none");
      assert(down.active && !down.focusVisible && !up.active);
      assert.notEqual(down.background, up.background);
      assert.equal(down.background, up.colour);
      assert.equal(down.colour, up.background);
      assert.equal(down.decoration, "underline");
      assert.equal(up.decoration, "none");
      assert.equal(down.outline.style, "none");
      assert.equal(down.border, up.border);
      assert.equal(down.shadow, up.shadow);
      assert.deepEqual(down.geometry, up.geometry);
      assert.equal(await page.locator("main").getAttribute("data-retried"), null);
      return { down, up };
    };
    const { down: retryPressed, up: retryPointer } = await checkPointerPress(
      "emergency-pointer-pressed",
    );
    await save(page, "emergency-pointer");
    await page.keyboard.press("ArrowRight");
    await nextPaint(page);
    const fallback = await control(retry);
    await save(page, "emergency-keyboard");
    await pressRetry();
    const retryStablePointer = await control(retry);
    assert(retryStablePointer.focus);
    assert.equal(retryStablePointer.outline.style, "none");
    assert.equal(
      retryStablePointer.background,
      retryStablePointer.focusVisible ? fallback.background : retryPointer.background,
    );
    await page.locator("main").dispatchEvent("fixture-palette");
    await page.locator("main").dispatchEvent("fixture-open");
    const retryUpdated = await control(page.locator(".loading-failure button"));
    assert.equal(retryUpdated.background, "rgb(70, 100, 91)");
    assert.equal(retryUpdated.colour, "rgb(233, 244, 237)");
    await page.keyboard.press("Escape");
    await nextPaint(page);
    const retryReturn = await control(retry);
    assert(retryReturn.focus && retryReturn.focusVisible);
    assert.equal(retryReturn.background, retryUpdated.colour);
    assert.equal(retryReturn.colour, retryUpdated.background);
    await page.emulateMedia({ forcedColors: "active" });
    await nextPaint(page);
    const forcedFallback = await control(retry);
    await save(page, "emergency-forced-colours");
    await page.keyboard.down("Space");
    await nextPaint(page);
    const forcedPressed = await control(retry);
    assert(forcedPressed.active && forcedPressed.focusVisible);
    assert.equal(forcedPressed.background, highlightText);
    assert.equal(forcedPressed.colour, highlight);
    assert.equal(forcedPressed.outline.style, "none");
    assert.equal(forcedPressed.border, forcedFallback.border);
    assert.deepEqual(forcedPressed.geometry, forcedFallback.geometry);
    await save(page, "emergency-forced-pressed");
    await page.keyboard.up("Space");
    await nextPaint(page);
    assert.equal(await page.locator("main").getAttribute("data-retried"), "yes");
    assert.equal((await control(retry)).active, false);
    await page.locator("main").evaluate((element) => element.removeAttribute("data-retried"));
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("main").getAttribute("data-retried"), "yes");
    await page.locator("main").evaluate((element) => element.removeAttribute("data-retried"));
    await retry.click();
    assert.equal(await page.locator("main").getAttribute("data-retried"), "yes");
    await page.keyboard.press("ArrowRight");
    await retry.focus();
    await nextPaint(page);
    assert.equal((await control(retry)).background, highlight);
    await page.locator("main").dispatchEvent("fixture-dispose");
    await nextPaint(page);
    assert.equal(
      await page.locator("main").getAttribute("data-cleaned"),
      '{"connected":false,"reset":true}',
    );
    await page.emulateMedia({ forcedColors: "none" });
    await page.goto(`${origin}emergency`);
    await mountRetry("default");
    const unconfigured = await retryWidth(retry);
    await page.goto(`${origin}emergency`);
    await mountRetry("unsupported");
    await page.keyboard.press("Tab");
    const unsupported = await control(retry);
    assert(unsupported.focus && unsupported.focusVisible && unsupported.outline.style === "auto");
    await save(page, "emergency-native-fallback");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("main").getAttribute("data-retried"), "yes");
    assert.deepEqual(await retryWidth(retry), unconfigured);

    await page.setViewportSize({ height: 720, width: 1280 });
    await page.goto(`${origin}emergency`);
    await mountRetry("content");
    const contentDesktopPress = await checkPointerPress("emergency-content-desktop-pressed");
    await page.keyboard.press("ArrowRight");
    await nextPaint(page);
    const contentWidth = await retryWidth(retry);
    assert(Math.abs(contentWidth.width - contentWidth.labelWidth - contentWidth.edges) < 0.5);
    assert(Math.abs(contentWidth.buttonCentre - contentWidth.panelCentre) < 1);
    assert.equal(contentWidth.height, numeric.height);
    assert.equal(contentWidth.font, numeric.font);
    const contentFocus = await control(retry);
    assert(contentFocus.focusVisible && contentFocus.outline.style === "none");
    await save(page, "emergency-content-width");

    await page.setViewportSize({ height: 360, width: 720 });
    await page.mouse.click(1, 1);
    const contentCompactPress = await checkPointerPress("emergency-content-compact-pressed");

    await page.setViewportSize({ height: 100, width: 620 });
    const short = await retryWidth(retry);
    assert(short.scrollable);
    assert(short.panelHeight <= 100 - 24);
    assert.equal(short.width, contentWidth.width);
    assert.equal(short.height, numeric.height);
    assert.equal(short.font, numeric.font);
    await retry.scrollIntoViewIfNeeded();
    await save(page, "emergency-content-short");

    await page.setViewportSize({ height: 100, width: 116 });
    const narrow = await retryWidth(retry);
    assert(narrow.scrollable);
    assert(narrow.width < contentWidth.width);
    assert.equal(narrow.width, narrow.panelContentWidth);
    assert(Math.abs(narrow.buttonCentre - narrow.panelCentre) < 1);
    assert.equal(narrow.height, numeric.height);
    assert.equal(narrow.font, numeric.font);
    await retry.scrollIntoViewIfNeeded();
    await save(page, "emergency-content-narrow");
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("main").getAttribute("data-retried"), "yes");

    console.log(
      JSON.stringify({
        browser: browser.version(),
        ordinary,
        selected,
        selectedFocused,
        forcedIcon,
        disabled,
        pointerCancel,
        pointerReturn,
        pressed,
        keyboardCancel,
        keyboardReturn,
        forcedShared,
        crashButton,
        crashSummary,
        pointerSummary,
        retryPointer,
        retryPressed,
        retryStablePointer,
        retryReturn,
        forcedCrashButton,
        forcedSummary,
        fallback,
        forcedFallback,
        forcedPressed,
        numeric,
        unconfigured,
        contentWidth,
        contentDesktopPress,
        contentCompactPress,
        short,
        narrow,
        unsupported,
      }),
    );
    for (const entry of [fallback, forcedFallback]) {
      assert(entry.focus && entry.focusVisible);
      assert.equal(entry.all, "important");
      assert.equal(entry.pointerEvents, "auto");
      assert.notEqual(entry.font, "1px");
      assert.notEqual(entry.geometry[2], 1);
      assert.equal(entry.outline.style, "none");
    }
    assert.equal(fallback.background, retryPointer.colour);
    assert.equal(fallback.colour, retryPointer.background);
    assert.deepEqual(fallback.geometry, retryPointer.geometry);
    assert.equal(fallback.border, retryPointer.border);
    assert.equal(fallback.shadow, retryPointer.shadow);
    for (const entry of [pointerCancel, pointerReturn, pointerSummary]) {
      assert(entry.focus && !entry.focusVisible);
      assert.equal(entry.outline.style, "none");
    }
    for (const entry of [
      keyboardCancel,
      keyboardReturn,
      pressed,
      crashButton,
      crashSummary,
      selectedFocused,
    ]) {
      assert(entry.focus && entry.focusVisible);
      assert.equal(entry.outline.style, "none");
    }
    assert.equal(keyboardCancel.background, pointerCancel.background);
    assert.notEqual(keyboardCancel.faceFill, pointerCancel.faceFill);
    assert.equal(keyboardReturn.background, "rgb(241, 219, 167)");
    assert.equal(keyboardReturn.colour, "rgb(62, 53, 43)");
    assert.equal(crashButton.background, "rgb(62, 53, 43)");
    assert.equal(crashButton.colour, "rgb(237, 183, 99)");
    assert.deepEqual(crashButton.geometry, crashIdle.geometry);
    assert.equal(crashButton.border, crashIdle.border);
    assert.equal(crashButton.shadow, crashIdle.shadow);
    // The summary row fills with its text and backdrop swapped while focused, and only then.
    assert.equal(crashSummary.background, "rgb(241, 219, 167)");
    assert.equal(crashSummary.colour, "rgb(62, 53, 43)");
    assert.equal(pointerSummary.background, "rgba(0, 0, 0, 0)");
    assert.equal(pointerSummary.colour, "rgb(241, 219, 167)");
    for (const entry of [pressed, keyboardReturn, pointerReturn]) {
      assert.deepEqual(entry.geometry, ordinary.geometry);
      assert.equal(entry.border, ordinary.border);
    }
    assert(pressed.active && pressed.shadow !== ordinary.shadow);
    assert.equal(keyboardReturn.shadow, ordinary.shadow);
    assert.notEqual(selected.background, ordinary.background);
    assert(selectedFocused.selected && forcedIcon.selected);
    assert.equal(selectedFocused.background, "rgb(166, 201, 185)");
    assert.deepEqual(selectedFocused.geometry, selected.geometry);
    assert.equal(selectedFocused.border, selected.border);
    assert.equal(selectedFocused.shadow, selected.shadow);
    assert.equal(selected.iconOpacity, "1");
    assert.equal(selectedFocused.iconOpacity, "0.65");
    assert.equal(forcedIcon.iconOpacity, "0.65");
    assert.notEqual(disabled.opacity, ordinary.opacity);
    assert.deepEqual(crashSummary.geometry, pointerSummary.geometry);
    for (const entry of [
      forcedShared,
      forcedCrashButton,
      forcedSummary,
      forcedFallback,
      forcedIcon,
    ]) {
      assert(entry.focus && entry.focusVisible);
      assert.equal(entry.outline.style, "none");
      assert.equal(entry.forcedAdjustment, "none");
      assert.equal(entry.background, highlight);
      assert.equal(entry.colour, highlightText);
    }
    assert.deepEqual(forcedShared.geometry, ordinary.geometry);

    // The kit screens outside the UI layer take the uiTheme roles and slots from the document
    // root, at the --ui-unit they inherit. With none set, each keeps its own type and colours,
    // even under a unit.
    await page.setViewportSize({ height: 520, width: 620 });
    await page.goto(origin);
    await page.evaluate(async () => {
      const crashPath = "/src/web/crash/dom/crashScreen.ts";
      const { installCrashScreen } = (await import(
        crashPath
      )) as typeof import("../../src/web/crash/dom/crashScreen.ts");
      const failurePath = "/src/web/progress/dom/loadingFailure.ts";
      const { mountLoadingFailure } = (await import(
        failurePath
      )) as typeof import("../../src/web/progress/dom/loadingFailure.ts");
      installCrashScreen(
        {
          buildLabel: "Theme fixture",
          colours: {
            background: "#3e352b",
            buttonFace: "#edb763",
            buttonLip: "#ad7c3c",
            ink: "#211b14",
            text: "#f1dba7",
          },
          dev: true,
          words: {
            body: "An error interrupted play.",
            reload: "Reload",
            title: "Play interrupted",
          },
        },
        window,
      );
      window.dispatchEvent(new ErrorEvent("error", { error: new Error("Theme fixture") }));
      // Mounted after the crash, so outside its inert siblings.
      const scaled = document.createElement("div");
      scaled.id = "scaled";
      scaled.style.setProperty("--ui-unit", "1.5");
      const notice = document.createElement("div");
      notice.id = "notice";
      document.body.append(scaled, notice);
      const title = { lineHeight: 1.25, sizePx: 20, weight: 700 };
      mountLoadingFailure(
        {
          onRetry: () => {},
          presentation: {
            action: {
              borderWidthPx: 3,
              heightPx: 48,
              highlightHeightPx: 1,
              paddingBottomPx: 4,
              paddingXPx: 12,
              shadeHeightPx: 4,
              widthPx: "content",
            },
            palette: {
              action: "#54442c",
              actionText: "#f1dba7",
              border: "#211b14",
              highlight: "#75603c",
              lip: "#35291a",
              panel: "#3e352b",
              shade: "#35291a",
              shadow: "#211b14",
              text: "#f1dba7",
            },
            panel: {
              bodyActionGapPx: 20,
              borderWidthPx: 2,
              lipHeightPx: 4,
              maxWidthPx: 328,
              paddingBottomPx: 16,
              paddingTopPx: 24,
              paddingXPx: 16,
              safeInsetPx: 12,
              shadowOffsetPx: 4,
              titleBodyGapPx: 12,
            },
            text: {
              action: { ...title, sizePx: 16 },
              body: { lineHeight: 1.4, sizePx: 16, weight: 400 },
              title,
            },
          },
        },
        scaled,
      ).update({ attempt: 1, error: undefined, kind: "failed" });
      mountLoadingFailure({ body: "Unsupported." }, notice).update({
        attempt: 0,
        error: undefined,
        kind: "failed",
      });
    });
    const reloadButton = ".crash-panel > .crash-button";
    const screenStyles = (selectors: string[]) =>
      page.evaluate(
        (selectors) =>
          Object.fromEntries(
            selectors.map((selector) => {
              const css = getComputedStyle(document.querySelector(selector)!);
              const { backgroundColor, borderTopColor, color, fontSize, fontWeight } = css;
              const type = `${fontSize}/${css.lineHeight} ${fontWeight}`;
              return [selector, `${type} ${color} on ${backgroundColor} in ${borderTopColor}`];
            }),
          ),
        selectors,
      );
    const screenSelectors = [
      ".crash",
      ".crash-panel",
      ".crash-title",
      ".crash-body",
      ".crash-stack",
      ".crash-actions .crash-button",
      reloadButton,
      "#scaled .loading-failure",
      "#scaled h2",
      "#scaled p",
      "#scaled button",
      "#notice .loading-failure",
      "#notice h2",
      "#notice p",
    ];
    const unthemed = await screenStyles(screenSelectors);
    await page.evaluate(async () => {
      const themePath = "/src/web/ui/dom/uiTheme.ts";
      const { setTextRoles, setUiColours } = (await import(
        themePath
      )) as typeof import("../../src/web/ui/dom/uiTheme.ts");
      const root = document.documentElement;
      setTextRoles(
        {
          body: { lineHeight: 20, size: 15, weight: 500 },
          heading: { lineHeight: 32, size: 28, weight: 800 },
          label: { lineHeight: 22, size: 17, weight: 600 },
          supporting: { lineHeight: 14, size: 11, weight: 300 },
        },
        root,
      );
      setUiColours(
        {
          buttonFace: 0x708090,
          buttonFocusFace: 0x203040,
          buttonFocusText: 0xf0e0d0,
          buttonPressedFace: 0x304050,
          buttonPressedText: 0xe0d0c0,
          buttonPrimaryFace: 0xa02030,
          buttonPrimaryText: 0xfffff0,
          buttonText: 0xf0f0f0,
          cardFace: 0xe0f0ff,
          frame: 0x405060,
          textPrimary: 0x102030,
        },
        root,
      );
    });
    const themed = await screenStyles(screenSelectors);
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const focusedReload = await screenStyles([reloadButton]);
    await page.keyboard.press("Shift+Tab");
    const focusedSummary = await screenStyles([".crash-details summary"]);
    await page.locator("#scaled button").focus();
    await nextPaint(page);
    const focusedRetry = await screenStyles(["#scaled button"]);
    const reloadBox = (await page.locator(reloadButton).boundingBox())!;
    await page.mouse.move(reloadBox.x + reloadBox.width / 2, reloadBox.y + reloadBox.height / 2);
    await page.mouse.down();
    await nextPaint(page);
    const pressedReload = await screenStyles([reloadButton]);
    await page.mouse.move(1, 1);
    await page.mouse.up();
    console.log(JSON.stringify({ focusedReload, focusedRetry, pressedReload, themed, unthemed }));
    console.log(JSON.stringify({ focusedSummary }));
    // Each screen's own type and colours, identical to the screens before they took the theme.
    assert.deepEqual(unthemed, {
      ".crash": "16px/24px 400 rgb(241, 219, 167) on rgb(62, 53, 43) in rgb(241, 219, 167)",
      ".crash-panel": "16px/24px 400 rgb(241, 219, 167) on rgba(0, 0, 0, 0) in rgb(241, 219, 167)",
      ".crash-title":
        "22px/27.5px 700 rgb(241, 219, 167) on rgba(0, 0, 0, 0) in rgb(241, 219, 167)",
      ".crash-body": "16px/24px 400 rgb(241, 219, 167) on rgba(0, 0, 0, 0) in rgb(241, 219, 167)",
      ".crash-stack": "12px/16.8px 400 rgb(241, 219, 167) on rgb(33, 27, 20) in rgb(241, 219, 167)",
      ".crash-actions .crash-button":
        "16px/24px 700 rgb(62, 53, 43) on rgb(237, 183, 99) in rgb(33, 27, 20)",
      ".crash-panel > .crash-button":
        "16px/24px 700 rgb(62, 53, 43) on rgb(237, 183, 99) in rgb(33, 27, 20)",
      "#scaled .loading-failure":
        "16px/normal 400 rgb(0, 0, 0) on rgb(62, 53, 43) in rgb(33, 27, 20)",
      "#scaled h2": "20px/25px 700 rgb(241, 219, 167) on rgba(0, 0, 0, 0) in rgb(241, 219, 167)",
      "#scaled p": "16px/22.4px 400 rgb(241, 219, 167) on rgba(0, 0, 0, 0) in rgb(241, 219, 167)",
      "#scaled button": "16px/20px 700 rgb(241, 219, 167) on rgb(84, 68, 44) in rgb(33, 27, 20)",
      "#notice .loading-failure":
        "16px/normal 400 rgb(0, 0, 0) on rgb(255, 255, 255) in rgb(0, 0, 0)",
      "#notice h2": "16px/normal 400 rgb(0, 0, 0) on rgb(255, 255, 255) in rgb(0, 0, 0)",
      "#notice p": "16px/normal 400 rgb(0, 0, 0) on rgb(255, 255, 255) in rgb(0, 0, 0)",
    });
    assert.deepEqual(themed, {
      ".crash": "15px/20px 500 rgb(16, 32, 48) on rgb(62, 53, 43) in rgb(16, 32, 48)",
      ".crash-panel": "15px/20px 500 rgb(16, 32, 48) on rgb(224, 240, 255) in rgb(64, 80, 96)",
      ".crash-title": "28px/32px 800 rgb(16, 32, 48) on rgba(0, 0, 0, 0) in rgb(16, 32, 48)",
      ".crash-body": "15px/20px 500 rgb(16, 32, 48) on rgba(0, 0, 0, 0) in rgb(16, 32, 48)",
      ".crash-stack": "11px/14px 300 rgb(16, 32, 48) on rgb(224, 240, 255) in rgb(16, 32, 48)",
      ".crash-actions .crash-button":
        "17px/22px 600 rgb(240, 240, 240) on rgb(112, 128, 144) in rgb(33, 27, 20)",
      ".crash-panel > .crash-button":
        "17px/22px 600 rgb(255, 255, 240) on rgb(160, 32, 48) in rgb(33, 27, 20)",
      "#scaled .loading-failure":
        "16px/normal 400 rgb(0, 0, 0) on rgb(224, 240, 255) in rgb(64, 80, 96)",
      "#scaled h2": "42px/48px 800 rgb(16, 32, 48) on rgba(0, 0, 0, 0) in rgb(16, 32, 48)",
      "#scaled p": "22.5px/30px 500 rgb(16, 32, 48) on rgba(0, 0, 0, 0) in rgb(16, 32, 48)",
      "#scaled button": "25.5px/33px 600 rgb(255, 255, 240) on rgb(160, 32, 48) in rgb(64, 80, 96)",
      "#notice .loading-failure":
        "16px/normal 400 rgb(16, 32, 48) on rgb(224, 240, 255) in rgb(16, 32, 48)",
      "#notice h2": "28px/32px 800 rgb(16, 32, 48) on rgb(224, 240, 255) in rgb(16, 32, 48)",
      "#notice p": "15px/20px 500 rgb(16, 32, 48) on rgb(224, 240, 255) in rgb(16, 32, 48)",
    });
    // The focused summary row takes the focus slots as its fill.
    assert.match(
      focusedSummary[".crash-details summary"]!,
      / rgb\(240, 224, 208\) on rgb\(32, 48, 64\) in /,
    );
    assert.deepEqual(focusedReload, {
      ".crash-panel > .crash-button":
        "17px/22px 600 rgb(240, 224, 208) on rgb(32, 48, 64) in rgb(33, 27, 20)",
    });
    assert.deepEqual(focusedRetry, {
      "#scaled button": "25.5px/33px 600 rgb(240, 224, 208) on rgb(32, 48, 64) in rgb(64, 80, 96)",
    });
    assert.deepEqual(pressedReload, {
      ".crash-panel > .crash-button":
        "17px/22px 600 rgb(224, 208, 192) on rgb(48, 64, 80) in rgb(33, 27, 20)",
    });
    // A theme whose text slot is the screen's ink, as Chibi's: the details take the panel body's
    // pair, never the ink on an ink face.
    await page.evaluate(async () => {
      const themePath = "/src/web/ui/dom/uiTheme.ts";
      const { setUiColours } = (await import(
        themePath
      )) as typeof import("../../src/web/ui/dom/uiTheme.ts");
      setUiColours(
        { cardFace: 0xd0d4d8, frame: 0x211b14, textPrimary: 0x211b14 },
        document.documentElement,
      );
    });
    const inked = await page.evaluate(() => {
      const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
      return {
        body: [style(".crash-body").color, style(".crash-panel").backgroundColor],
        stack: [style(".crash-stack").color, style(".crash-stack").backgroundColor],
      };
    });
    console.log(JSON.stringify({ inked }));
    assert.notEqual(inked.stack[0], inked.stack[1]);
    assert.deepEqual(inked.stack, inked.body);
    assert.deepEqual(inked.stack, ["rgb(33, 27, 20)", "rgb(208, 212, 216)"]);

    // A HUD disc's ring sits --ui-hud-disc-ring-inset units inside the edge in every state, with
    // the state's fill between; unset or 0 it touches the edge, as before. A rim takes the band's
    // outer units from the disc's edge, --ui-hud-disc-rim-inset inside the edge, with nothing
    // painted beyond it. The disc's box and hit area do not move.
    await page.goto(`${origin}parts`);
    await page.evaluate(async () => {
      const discPath = "/src/web/ui/dom/controls/hudDisc.ts";
      const { createHudDisc } = (await import(
        discPath
      )) as typeof import("../../src/web/ui/dom/controls/hudDisc.ts");
      const pagerPath = "/src/web/ui/dom/controls/pager.ts";
      const { createPager } = (await import(
        pagerPath
      )) as typeof import("../../src/web/ui/dom/controls/pager.ts");
      const statePath = "/src/ui/actions/pager.ts";
      const { pagerState } = (await import(
        statePath
      )) as typeof import("../../src/ui/actions/pager.ts");
      const rule = { holdMs: 500, slopPx: 5 };
      const discs = document.querySelector<HTMLElement>("#discs")!;
      const views: Record<string, ReturnType<typeof createHudDisc>> = {};
      for (const kind of ["inset", "unset", "zero", "rim"]) {
        const view = createHudDisc(document, {
          className: `fixture-disc fixture-${kind}`,
          getAction: () => ({ activate: () => {} }),
          name: kind,
          rule,
          size: "disc",
          sizes: { disc: { face: 20, icon: 8 } },
        });
        view.element.id = `disc-${kind}`;
        discs.append(view.element);
        views[kind] = view;
      }
      Object.assign(window, { fixtureDiscs: views });
      for (const parent of ["#pagers", "#scaled-pager"]) {
        const pager = createPager(document, {
          countText: (state) => `${state.page + 1} / ${state.pages}`,
          labels: { next: "Next", previous: "Previous" },
          refusal: { cue: { shake: 3, stepMs: 5000, steps: 2 }, reducedMotion: () => false },
          rule,
          state: () => pagerState(0, 3),
          step: () => {},
        });
        document.querySelector(parent)!.prepend(pager.element);
      }
    });
    const decoder = await browser.newPage();
    // Pixels at points in the disc's box, at 4 px a unit; a null y is the centre row.
    const pixels = async (id: string, points: (readonly [number, number | null])[]) => {
      const png = await page.locator(id).screenshot({ animations: "disabled" });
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
          return points.map(([x, y]) => {
            const [r, g, b] = context.getImageData(x, y ?? image.height / 2, 1, 1).data;
            return `${r},${g},${b}`;
          });
        },
        { data: png.toString("base64"), points },
      );
    };
    // Depths along the centre row from the left edge: the edge, the unit inside it, the next two
    // and the fill beyond.
    const ringPoints = [2, 6, 10, 14, 20].map((x) => [x, null] as const);
    const ringRow = (id: string) => pixels(id, ringPoints);
    const [red, blue, white, green, yellow] = [
      "255,0,0",
      "0,0,255",
      "255,255,255",
      "0,255,0",
      "255,255,0",
    ];
    const [clear, magenta, cyan, orange] = ["0,0,0", "255,0,255", "0,255,255", "255,128,0"];
    // The rim disc along the centre row: a unit outside the disc's edge, the rim, the band, the
    // ring and the fill; then the box's corner and a point inside it just outside the circle.
    const rimPoints = [
      [2, null],
      [6, null],
      [10, null],
      [16, null],
      [26, null],
      [2, 2],
      [12, 12],
    ] as const;
    const rimRow = () => pixels("#disc-rim", [...rimPoints]);
    const boxes = await page.evaluate(() =>
      ["inset", "unset", "zero", "rim"].map((kind) => {
        const { height, width } = document.querySelector(`#disc-${kind}`)!.getBoundingClientRect();
        return [width, height];
      }),
    );
    assert.deepEqual(boxes, [
      [80, 80],
      [80, 80],
      [80, 80],
      [80, 80],
    ]);
    // Circle edges antialias by page position, so unset and 0 compare as computed layers.
    const layers = await page.evaluate(() =>
      ["unset", "zero"].map((kind) => {
        const face = document.querySelector(`#disc-${kind} > .ui-hud-disc-face`)!;
        const { borderTopWidth, boxShadow, inset } = getComputedStyle(face, "::before");
        return `${inset} | ${borderTopWidth} | ${boxShadow}`;
      }),
    );
    assert.deepEqual(layers, [
      "0px | 8px | rgb(0, 0, 255) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px",
      "0px | 8px | rgb(0, 0, 255) 0px 0px 0px 0px, rgba(0, 0, 0, 0) 0px 0px 0px 0px",
    ]);
    assert.deepEqual(await ringRow("#disc-unset"), [red, white, white, blue, blue]);
    assert.deepEqual(await ringRow("#disc-inset"), [red, blue, white, white, blue]);
    assert.deepEqual(await rimRow(), [clear, magenta, blue, white, blue, clear, clear]);
    const bandHit = await page.evaluate(() => {
      const { height, x, y } = document.querySelector("#disc-inset")!.getBoundingClientRect();
      return document.elementFromPoint(x + 6, y + height / 2)?.closest("button")?.id;
    });
    assert.equal(bandHit, "disc-inset");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "disc-inset");
    assert.deepEqual(await ringRow("#disc-inset"), [red, green, white, white, green]);
    // Past the unset and zero discs to the rim disc.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "disc-rim");
    assert.deepEqual(await rimRow(), [clear, cyan, green, white, green, clear, clear]);
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      const { fixtureDiscs } = window as unknown as {
        fixtureDiscs: Record<string, { setPressed(pressed: boolean): void }>;
      };
      fixtureDiscs.inset!.setPressed(true);
      fixtureDiscs.unset!.setPressed(true);
      fixtureDiscs.rim!.setPressed(true);
    });
    assert.deepEqual(await ringRow("#disc-inset"), [red, yellow, white, white, yellow]);
    assert.deepEqual(await ringRow("#disc-unset"), [red, white, white, yellow, yellow]);
    assert.deepEqual(await rimRow(), [clear, orange, yellow, white, yellow, clear, clear]);
    // Forced colours set the fill layer aside, rim and ring with it.
    await page.emulateMedia({ forcedColors: "active" });
    const forcedLayer = await page.evaluate(
      () =>
        getComputedStyle(document.querySelector("#disc-rim > .ui-hud-disc-face")!, "::before")
          .display,
    );
    await page.emulateMedia({ forcedColors: "none" });
    assert.equal(forcedLayer, "none");
    await decoder.close();

    // A pager's refused Previous shakes outside any --ui-unit at the default unit of 1, and by the
    // unit where one is set.
    const shake = async (selector: string) => {
      const previous = page.locator(`${selector} > button`).first();
      // An unavailable step is aria-disabled, so the press skips the enabled check.
      await previous.click({ force: true });
      return previous.evaluate(
        (element) =>
          `${element.getAttribute("data-ui-refusal-shake")} ${getComputedStyle(element).translate}`,
      );
    };
    const shakes = [await shake("#pagers > .ui-pager"), await shake("#scaled-pager > .ui-pager")];
    console.log(JSON.stringify({ shakes }));
    assert.deepEqual(shakes, ["left -3px", "left -6px"]);

    // A close button changes only its face fill and glyph colour when focused or pressed. Its
    // glyph stays opaque, and no state adds an outline, border or shadow, normal or in forced
    // colours.
    await page.route(`${origin}close`, (route) =>
      route.fulfill({
        body: closeMarkup,
        contentType: "text/html",
        headers: { "Content-Security-Policy": csp },
      }),
    );
    await page.route(`${origin}close.css`, (route) =>
      route.fulfill({ body: closeCss, contentType: "text/css" }),
    );
    const openClose = async () => {
      await page.goto(`${origin}close`);
      await page.evaluate(async () => {
        const closePath = "/src/web/ui/dom/controls/closeButton.ts";
        const { createCloseButton } = (await import(
          closePath
        )) as typeof import("../../src/web/ui/dom/controls/closeButton.ts");
        const view = createCloseButton(document, {
          getAction: () => ({ activate: () => {} }),
          name: "Close",
          rule: { holdMs: 500, slopPx: 5 },
        });
        view.element.id = "close";
        document.querySelector("#close-root")!.append(view.element);
        Object.assign(window, { fixtureClose: view });
      });
    };
    const closeState = () =>
      page.evaluate(() => {
        const button = document.querySelector<HTMLButtonElement>("#close")!;
        const face = button.querySelector(":scope > .ui-close-face")!;
        const glyph = face.querySelector(':scope > [aria-hidden="true"]')!;
        const rings = [button, face].map((element) => {
          const { borderTopWidth, boxShadow, outlineStyle } = getComputedStyle(element);
          return `${outlineStyle} ${boxShadow} ${borderTopWidth}`;
        });
        const { backgroundColor, color } = getComputedStyle(face);
        return {
          fill: backgroundColor,
          ink: color,
          opacity: getComputedStyle(glyph).opacity,
          rings,
        };
      });
    const closeView = (change: string) =>
      page.evaluate((change) => {
        const { fixtureClose } = window as unknown as {
          fixtureClose: { element: HTMLButtonElement; setPressed(pressed: boolean): void };
        };
        const { element } = fixtureClose;
        if (change === "press" || change === "release") {
          fixtureClose.setPressed(change === "press");
        } else if (change === "blur") {
          element.blur();
        } else {
          element.disabled = change === "disable";
        }
      }, change);
    const ringless = ["none none 0px", "none none 0px"];
    const closeStates = async (colours: {
      disabled: string;
      focusFill: string;
      focusInk: string;
      idleInk: string;
      pressedFill: string;
      pressedInk: string;
    }) => {
      await openClose();
      const clearFill = "rgba(0, 0, 0, 0)";
      const idle = { fill: clearFill, ink: colours.idleInk, opacity: "1", rings: ringless };
      assert.deepEqual(await closeState(), idle);
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.id), "close");
      assert.equal(await page.locator("#close").evaluate((e) => e.matches(":focus-visible")), true);
      const focused = { ...idle, fill: colours.focusFill, ink: colours.focusInk };
      assert.deepEqual(await closeState(), focused);
      const pressed = { ...idle, fill: colours.pressedFill, ink: colours.pressedInk };
      await closeView("press");
      assert.deepEqual(await closeState(), pressed);
      await closeView("blur");
      assert.deepEqual(await closeState(), pressed);
      await closeView("release");
      assert.deepEqual(await closeState(), idle);
      await closeView("disable");
      assert.deepEqual(await closeState(), { ...idle, ink: colours.disabled });
    };
    await closeStates({
      disabled: "rgb(9, 9, 9)",
      focusFill: "rgb(10, 20, 30)",
      focusInk: "rgb(40, 50, 60)",
      idleInk: "rgb(1, 2, 3)",
      pressedFill: "rgb(70, 80, 90)",
      pressedInk: "rgb(100, 110, 120)",
    });
    await page.emulateMedia({ forcedColors: "active" });
    const [forcedHighlight, forcedHighlightText] = [
      await systemColour(page, "Highlight"),
      await systemColour(page, "HighlightText"),
    ];
    assert.notEqual(forcedHighlight, forcedHighlightText);
    await closeStates({
      disabled: await systemColour(page, "GrayText"),
      focusFill: forcedHighlight,
      focusInk: forcedHighlightText,
      idleInk: await systemColour(page, "ButtonText"),
      pressedFill: forcedHighlight,
      pressedInk: forcedHighlightText,
    });
    await page.emulateMedia({ forcedColors: "none" });
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
