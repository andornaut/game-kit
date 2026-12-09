import { cssHex } from "../../../../colour.ts";
import {
  type ControlAvailability,
  controlPresentation,
  DIVIDER_CLEARANCE,
  type PageDividerStyle,
  validatePageDivider,
} from "../../../../ui/controlPresentation.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";

// Keep relevant unmet controls focusable and render their visible explanation. The capture guard
// blocks unavailable clicks before normal action listeners. Custom action paths use invokeControl.
export function bindButtonAvailability(
  context: {
    readonly getAvailability: () => ControlAvailability;
    readonly onUnavailable?: (reason: string) => void;
    readonly reason: HTMLElement;
  },
  button: HTMLButtonElement,
): { dispose(): void; refresh(): ReturnType<typeof controlPresentation> } {
  function refresh(): ReturnType<typeof controlPresentation> {
    const presentation = controlPresentation(context.getAvailability());
    button.hidden = !presentation.visible;
    button.disabled = false;
    button.setAttribute("aria-disabled", String(!presentation.executable));
    context.reason.textContent = presentation.reason ?? "";
    context.reason.hidden = presentation.reason === undefined;
    if (presentation.reason === undefined) {
      button.removeAttribute("aria-description");
    } else {
      button.setAttribute("aria-description", presentation.reason);
    }
    return presentation;
  }

  function prevent(event: Event): void {
    event.preventDefault();
    event.stopImmediatePropagation();
  }

  function guard(event: Event): void {
    let presentation: ReturnType<typeof controlPresentation>;
    try {
      presentation = refresh();
    } catch (error) {
      prevent(event);
      throw error;
    }
    if (!presentation.executable) {
      prevent(event);
      if (presentation.reason !== undefined) {
        context.onUnavailable?.(presentation.reason);
      }
    }
  }

  refresh();
  button.addEventListener("click", guard, true);
  return {
    dispose: () => button.removeEventListener("click", guard, true),
    refresh,
  };
}

// Set once on the page/modal theme root. Every page divider inherits this same token pair.
export function setPageDivider(style: PageDividerStyle, root: HTMLElement): void {
  validatePageDivider(style);
  writeLayoutProperties({ "--ui-page-divider-thickness": style.thickness }, root);
  root.style.setProperty("--ui-page-divider-colour", cssHex(style.colour));
}

export interface PageDividerOptions {
  readonly orientation?: "horizontal" | "vertical";
  // Reserve the shared clearance within the element. Omit when the parent places the band.
  readonly clearance?: boolean;
}

export function createPageDivider(
  document: Document,
  { clearance = false, orientation = "horizontal" }: PageDividerOptions = {},
): HTMLHRElement {
  const divider = document.createElement("hr");
  divider.classList.add("ui-page-divider");
  if (orientation === "vertical") {
    divider.setAttribute("aria-orientation", "vertical");
  }
  if (clearance) {
    divider.setAttribute("data-ui-page-divider-clearance", "");
    writeLayoutProperties({ "--ui-page-divider-clearance": DIVIDER_CLEARANCE }, divider);
  }
  return divider;
}
