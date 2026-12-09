// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

import { wireInstallButton } from "./dom/launch/installButton.ts";
import type { InstallFlow } from "./dom/launch/installFlow.ts";
import type { InstallStepsKind } from "./installState.ts";
import {
  INSTALL_STEPS_CLASSES,
  INSTALL_STEPS_TEXT,
  installStepsDialogHtml,
  installStepsGlyph,
  type InstallStepsText,
} from "./installSteps.ts";

const KINDS: readonly InstallStepsKind[] = [
  "chromiumAndroid",
  "chromiumDesktop",
  "firefoxAndroid",
  "firefoxDesktop",
  "ios",
  "other",
  "safariMac",
  "samsungInternet",
];

function dialog(html: string): HTMLDialogElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  return host.firstElementChild as HTMLDialogElement;
}

it("words every kind and draws the control its steps start from", () => {
  expect(Object.keys(INSTALL_STEPS_TEXT).sort()).toEqual(KINDS);
  expect(KINDS.map(installStepsGlyph)).toEqual([
    "menu",
    "install",
    "menu",
    undefined,
    "share",
    "menu",
    "menu",
    "menu",
  ]);
});

it("emits one hidden titled section per kind in kind order, then the close button", () => {
  const steps = dialog(
    installStepsDialogHtml({ classes: { close: "app-button" }, closeLabel: "Close", id: "steps" }),
  );
  expect(steps.tagName).toBe("DIALOG");
  expect(steps.id).toBe("steps");
  expect(steps.className).toBe(INSTALL_STEPS_CLASSES.dialog);
  expect(steps.getAttribute("aria-labelledby")).toBe("steps-other");
  const sections = [...steps.querySelectorAll<HTMLElement>("[data-steps]")];
  expect(sections.map((section) => section.dataset.steps)).toEqual(KINDS);
  expect(sections.every((section) => section.hidden)).toBe(true);
  for (const section of sections) {
    const kind = section.dataset.steps as InstallStepsKind;
    expect(section.querySelector("h2")?.id).toBe(`steps-${kind}`);
    expect(section.querySelector("h2")?.textContent).toBe(INSTALL_STEPS_TEXT[kind].title);
    expect(section.querySelector("p")?.textContent).toBe(INSTALL_STEPS_TEXT[kind].steps);
  }
  const buttons = steps.querySelectorAll("button");
  expect(buttons).toHaveLength(1);
  expect(buttons[0]!.className).toBe(`${INSTALL_STEPS_CLASSES.close} app-button`);
  expect(buttons[0]!.textContent).toBe("Close");
});

it("escapes the game's words and refuses an id that cannot scope the titles", () => {
  const text: InstallStepsText = {
    ...INSTALL_STEPS_TEXT,
    ios: { steps: 'Tap <Share> & "Add"', title: "It's <b>" },
  };
  const steps = dialog(installStepsDialogHtml({ closeLabel: "<Close>", id: "s", text }));
  expect(steps.querySelector("#s-ios")?.textContent).toBe("It's <b>");
  expect(steps.querySelector('[data-steps="ios"] p')?.textContent).toBe('Tap <Share> & "Add"');
  expect(steps.querySelector("button")?.textContent).toBe("<Close>");
  expect(() => installStepsDialogHtml({ closeLabel: "Close", id: '1" onclick="x' })).toThrow(
    RangeError,
  );
});

it("opens the kind's section from the install button and closes on its button", async () => {
  const steps = dialog(installStepsDialogHtml({ closeLabel: "Close", id: "install-steps" }));
  document.body.append(steps);
  const showModal = vi.fn();
  const close = vi.fn();
  Object.assign(steps, { close, showModal });
  const button = document.createElement("button");
  const flow: InstallFlow = {
    install: () => Promise.resolve("steps"),
    onChange: () => () => undefined,
    state: () => "steps",
    stepsKind: "ios",
  };
  wireInstallButton(flow, button, steps);
  button.click();
  await Promise.resolve();
  await Promise.resolve();
  expect(showModal).toHaveBeenCalledOnce();
  expect(steps.getAttribute("aria-labelledby")).toBe("install-steps-ios");
  expect(
    [...steps.querySelectorAll<HTMLElement>("[data-steps]")]
      .filter((section) => !section.hidden)
      .map((section) => section.dataset.steps),
  ).toEqual(["ios"]);
  steps.querySelector("button")!.click();
  expect(close).toHaveBeenCalledOnce();
  steps.remove();
});
