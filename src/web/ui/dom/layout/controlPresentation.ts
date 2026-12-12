import { cssHex } from "../../../../colour.ts";
import {
  DIVIDER_CLEARANCE,
  type PageDividerStyle,
  validatePageDivider,
} from "../../../../ui/controlPresentation.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";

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
