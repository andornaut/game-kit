// The crash screen: plain HTML over the whole page, since the canvas may be what broke. It
// writes nothing; a game that saves as it goes keeps what it last saved. Its styles are
// web/crash/dom/crash.css, which the game imports (a script cannot add a <style> under a CSP
// without 'unsafe-inline'), in the game's colours, which the screen sets as CSS variables. The
// stylesheet takes the uiTheme text roles and colour slots set on the document root, else these
// colours and its own type. It tracks the input modality from install and focuses Reload through
// focusDefault (web/ui/dom/focusModality), so the focus fill and ring show only after keyboard
// input and a touch device has nothing focused until a key is pressed. A
// touch press marks its button data-ui-pressed until the touch lifts, cancels or moves off it,
// since a touch shows no :active before it lifts.
import type { HoldActionBinding } from "../../input/dom/index.ts";
import { bindHoldAction } from "../../ui/dom/controls/actionRoot.ts";
import { bindScroller } from "../../ui/dom/controls/scroller.ts";
import { copyText } from "../../ui/dom/copyText.ts";
import { focusDefault, trackInputModality } from "../../ui/dom/focusModality.ts";
import type { ForegroundInput } from "../../ui/dom/foregroundInput.ts";
import { createNativeButton } from "../../ui/dom/nativeButton.ts";
import {
  CRASH_TEXT,
  crashGate,
  type CrashReport,
  crashView,
  type CrashWords,
  reportFromErrorEvent,
  reportFromRejection,
} from "../index.ts";

// The screen's colours, as CSS colours: the page behind the panel and a button's text, the text
// and the panel's border, a button's face and the lip under it (its pressed edge), and the
// darkest colour, for the panel's shadow, the button's border and the details' backdrop. Where a
// game sets them, the uiTheme slots replace the text, panel border and button colours, and
// cardFace fills the panel and the details' backdrop.
export interface CrashColours {
  readonly background: string;
  readonly buttonFace: string;
  readonly buttonLip: string;
  readonly ink: string;
  readonly text: string;
}

// Where Reload sits: "panel" puts it last in the panel, after the details and their own Copy row;
// "actions" puts it in one action row after the details, after Copy, which moves out of the
// details, or alone in that row without them.
export type CrashReloadPlacement = "actions" | "panel";

export interface CrashScreenOptions {
  // Binds Reload and Copy. Default: the root-free bindHoldAction (web/ui/dom/controls/actionRoot),
  // which holds them for the Kit's 500 ms with no action root above the screen.
  readonly bindHoldAction?: HoldActionBinding;
  // A line naming the build (web/buildLabel), above the details.
  readonly buildLabel: string;
  readonly colours: CrashColours;
  // Whether the screen shows the message and stack, with a Copy button.
  readonly dev: boolean;
  readonly foregroundInput?: ForegroundInput;
  // Default "panel".
  readonly reloadPlacement?: CrashReloadPlacement;
  // Default: CRASH_TEXT.
  readonly words?: CrashWords;
}

export interface CrashScreen {
  // Stops the game under the screen when a crash opens it; set once the game exists. Any error
  // it throws is logged and ignored.
  stopGameOnCrash(stop: () => void): void;
}

// The page the screen listens on and draws in: the game's window.
// Its document's window holds the clipboard.
export type CrashPage = Pick<Window, "addEventListener" | "document" | "getSelection" | "location">;

function el<K extends keyof HTMLElementTagNameMap>(
  document: Document,
  tag: K,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

function button(
  document: Document,
  actions: Parameters<HoldActionBinding>[0][],
  text: string,
  onClick: () => void,
): HTMLButtonElement {
  const element = createNativeButton(document, text);
  element.className = "crash-button";
  element.addEventListener("click", onClick);
  actions.push({ activate: onClick, available: () => !element.disabled, element });
  return element;
}

// Marks a crash button data-ui-pressed for the primary touch pressing it, and clears the mark when
// the touch lifts, cancels or moves off the button. Other pointers keep the native :active.
function trackTouchPresses(document: Document, screen: HTMLElement): void {
  let pressed: { readonly button: Element; readonly pointerId: number } | undefined;
  const release = (event: PointerEvent) => {
    if (pressed !== undefined && event.pointerId === pressed.pointerId) {
      pressed.button.removeAttribute("data-ui-pressed");
      pressed = undefined;
    }
  };
  screen.addEventListener("pointerdown", (event) => {
    const { target } = event;
    const button = target instanceof Element ? target.closest(".crash-button") : null;
    if (
      pressed !== undefined ||
      event.pointerType !== "touch" ||
      !event.isPrimary ||
      button === null
    ) {
      return;
    }
    pressed = { button, pointerId: event.pointerId };
    button.setAttribute("data-ui-pressed", "");
  });
  screen.addEventListener("pointermove", (event) => {
    if (
      pressed !== undefined &&
      event.pointerId === pressed.pointerId &&
      !pressed.button.contains(document.elementFromPoint(event.clientX, event.clientY))
    ) {
      release(event);
    }
  });
  screen.addEventListener("pointerup", release);
  screen.addEventListener("pointercancel", release);
}

// The details are for developers, so their words are the kit's.
function detailsSection(
  page: CrashPage,
  actions: Parameters<HoldActionBinding>[0][],
  text: string,
  copyRow: HTMLElement | undefined,
): HTMLDetailsElement {
  const { document } = page;
  const pre = el(document, "pre", "crash-stack", text);
  const status = el(document, "p", "crash-status");
  status.setAttribute("role", "status");
  // Where the clipboard is missing (plain http) or refuses, the text is selected for a manual copy.
  const copy = () => {
    void copyText({ document }, text).then((result) => {
      if (result === "copied") {
        status.textContent = "Copied.";
        return;
      }
      page.getSelection()?.selectAllChildren(pre);
      status.textContent = "Copy failed: the text is selected.";
    });
  };
  const copyButton = button(document, actions, "Copy", copy);
  // In a shared action row Copy goes there and the details keep only the status.
  if (copyRow !== undefined) {
    copyRow.append(copyButton);
  }
  const details = el(
    document,
    "details",
    "crash-details",
    el(document, "summary", "", "Error details"),
    pre,
    ...(copyRow === undefined ? [el(document, "div", "crash-actions", copyButton)] : []),
    status,
  );
  // The text takes a tab stop while it is taller than its box, so a keyboard can scroll it.
  bindScroller({ refit: [{ target: details, type: "toggle" }] }, pre);
  return details;
}

function showCrashScreen(page: CrashPage, options: CrashScreenOptions, report: CrashReport): void {
  const { document } = page;
  const view = crashView(options.words ?? CRASH_TEXT, options.dev, report);
  const title = el(document, "h1", "crash-title", view.title);
  title.id = "crash-title";
  const body = el(document, "p", "crash-body", view.body);
  body.id = "crash-body";
  const actions: Parameters<HoldActionBinding>[0][] = [];
  const reload = button(document, actions, view.reload, () => page.location.reload());
  reload.setAttribute("data-ui-button-role", "primary");
  const panel = el(document, "div", "crash-panel", title, body);
  const row =
    options.reloadPlacement === "actions" ? el(document, "div", "crash-actions") : undefined;
  if (view.details !== undefined) {
    panel.append(detailsSection(page, actions, `${options.buildLabel}\n${view.details}`, row));
  }
  if (row === undefined) {
    panel.append(reload);
  } else {
    row.setAttribute("data-crash-placement", "actions");
    row.append(reload);
    panel.append(row);
  }
  const screen = el(document, "div", "crash", panel);
  const { colours } = options;
  for (const [name, colour] of [
    ["background", colours.background],
    ["button-face", colours.buttonFace],
    ["button-lip", colours.buttonLip],
    ["ink", colours.ink],
    ["text", colours.text],
  ] as const) {
    screen.style.setProperty(`--crash-${name}`, colour);
  }
  screen.setAttribute("role", "alertdialog");
  screen.setAttribute("aria-modal", "true");
  screen.setAttribute("aria-labelledby", title.id);
  screen.setAttribute("aria-describedby", body.id);
  // A game may listen for keys on window (Phaser does) and swallow Enter or Space.
  screen.addEventListener("keydown", (event) => event.stopPropagation());
  trackTouchPresses(document, screen);

  for (const child of document.body.children) {
    child.toggleAttribute("inert", true);
  }
  document.body.append(screen);
  focusDefault(reload);
  // Both buttons share their native semantic closures. Summary and text selection stay native.
  const stops: (() => void)[] = [];
  try {
    options.foregroundInput?.register({
      layer: "crash",
      resolve: (target) => {
        const action = actions.find(({ element }) => element.contains(target as Node));
        return action === undefined ? undefined : { ...action, native: true };
      },
      root: screen,
    });
    for (const action of actions) {
      stops.push((options.bindHoldAction ?? bindHoldAction)(action));
    }
  } catch (error) {
    for (const stop of stops) {
      try {
        stop();
      } catch {
        /* Keep the native crash screen usable. */
      }
    }
    console.error("Crash screen: action binding failed", error);
  }
}

// Listens on page (the game's window) for uncaught errors and unhandled rejections and shows the
// screen on the first crash (crashGate). Throws RangeError on an unknown reloadPlacement. Call it
// before any other game module loads, so an error thrown while one loads shows the screen rather
// than a blank page. Phaser 4 does not catch errors in its game step: they reach window's error
// event and stop its requestAnimationFrame loop.
export function installCrashScreen(options: CrashScreenOptions, page: CrashPage): CrashScreen {
  const placement = options.reloadPlacement;
  if (placement !== undefined && placement !== "actions" && placement !== "panel") {
    throw new RangeError("Unknown crash Reload placement");
  }
  // From install, so the keys pressed before a crash decide whether Reload shows its ring.
  trackInputModality(page.document);
  const accept = crashGate();
  let stopGame = () => {};
  const crash = (report: CrashReport) => {
    if (!accept(report)) {
      return;
    }
    try {
      stopGame();
    } catch (error) {
      console.error("Crash screen: stopping the game failed", error);
    }
    showCrashScreen(page, options, report);
  };
  page.addEventListener("error", (event) => crash(reportFromErrorEvent(event)));
  page.addEventListener("unhandledrejection", (event) => crash(reportFromRejection(event.reason)));
  return {
    stopGameOnCrash: (stop) => {
      stopGame = stop;
    },
  };
}
