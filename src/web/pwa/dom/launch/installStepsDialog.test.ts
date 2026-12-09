// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";

import { installStepsDialogHtml } from "../../installSteps.ts";
import { wireInstallButton } from "./installButton.ts";
import type { InstallFlow } from "./installFlow.ts";

function dialog(html: string): HTMLDialogElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  return host.firstElementChild as HTMLDialogElement;
}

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
