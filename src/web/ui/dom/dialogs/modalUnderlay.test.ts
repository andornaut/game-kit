// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";

import { createModalInputGate } from "../../../../input/modalInput.ts";
import { MODAL_RASTER_DIM } from "../../../../view/modalDim.ts";
import { followModalUnderlay, refreshModalDim, setModalDimmed } from "./modalUnderlay.ts";

const DIM = `brightness(${MODAL_RASTER_DIM.brightness})`;

afterEach(() => {
  document.body.replaceChildren();
});

function root() {
  const element = document.createElement("div");
  document.body.append(element);
  return element;
}

describe("followModalUnderlay", () => {
  it("dims, inerts and hides a root while a modal is open, and restores only what it changed", () => {
    const gate = createModalInputGate();
    const hud = root();
    hud.style.filter = "saturate(2)";
    hud.setAttribute("aria-hidden", "false");
    const stop = followModalUnderlay(gate, hud);
    expect(hud.style.filter).toBe("saturate(2)");
    const modal = gate.open();
    expect(hud.style.filter).toBe(`saturate(2) ${DIM}`);
    expect(hud.inert).toBe(true);
    expect(hud.getAttribute("aria-hidden")).toBe("true");
    modal.close();
    expect(hud.style.filter).toBe("saturate(2)");
    expect(hud.inert).toBe(false);
    expect(hud.getAttribute("aria-hidden")).toBe("false");
    gate.open();
    stop();
    expect(hud.style.filter).toBe("saturate(2)");
    expect(hud.inert).toBe(false);
  });

  it("keeps a root inert that the game made inert itself", () => {
    const gate = createModalInputGate();
    const hud = root();
    hud.inert = true;
    followModalUnderlay(gate, hud);
    gate.open().close();
    expect(hud.inert).toBe(true);
    expect(hud.hasAttribute("aria-hidden")).toBe(false);
  });

  it("stays covered while any follower on the root sees a modal", () => {
    const first = createModalInputGate();
    const second = createModalInputGate();
    const hud = root();
    followModalUnderlay(first, hud);
    followModalUnderlay(second, hud);
    const modal = first.open();
    const other = second.open();
    modal.close();
    expect(hud.inert).toBe(true);
    expect(hud.style.filter).toBe(DIM);
    other.close();
    expect(hud.inert).toBe(false);
    expect(hud.style.filter).toBe("");
  });
});

describe("setModalDimmed", () => {
  it("darkens nested roots once, and hands the dim to the inner root when the outer clears", () => {
    const outer = root();
    const inner = document.createElement("div");
    outer.append(inner);
    setModalDimmed(outer, true);
    setModalDimmed(inner, true);
    expect(outer.style.filter).toBe(DIM);
    expect(inner.style.filter).toBe("");
    setModalDimmed(outer, false);
    expect(outer.style.filter).toBe("");
    expect(inner.style.filter).toBe(DIM);
    setModalDimmed(inner, false);
    expect(inner.style.filter).toBe("");
  });

  it("keeps a filter the game set while dimmed, and reapplies the dim on refresh", () => {
    const panel = root();
    const art = document.createElement("img");
    panel.append(art);
    setModalDimmed(panel, true);
    panel.style.filter = "grayscale(1)";
    refreshModalDim(art);
    expect(panel.style.filter).toBe(`grayscale(1) ${DIM}`);
    setModalDimmed(panel, false);
    expect(panel.style.filter).toBe("grayscale(1)");
  });
});
