// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../../input/modalInput.ts";
import { type ActionRoot, createActionRoot } from "../../../ui/dom/controls/actionRoot.ts";
import { createModalLayer, type ModalLayer } from "../../../ui/dom/dialogs/modalLayer.ts";
import { UPDATE_OFFER_TEXT, type UpdateOffer } from "../../index.ts";
import { createUpdateOfferState, type UpdateOfferState } from "./updateOffer.ts";
import { mountUpdateOfferCard, type UpdateOfferCardContext } from "./updateOfferCard.ts";

// Every measured part is 60 by 20 px, so the card lays out.
vi.mock("../../../ui/dom/layoutSize.ts", () => ({
  layoutBorderBoxSize: () => ({ height: 20, width: 60 }),
}));

const CLOSE = { face: { height: 24, width: 24, x: 6, y: 6 } };
const CONTENT = { height: 540, width: 960, x: 0, y: 0 };

// An offer whose switch the test settles.
function fakeOffer(version = "2") {
  const saves: (() => void | PromiseLike<void>)[] = [];
  let settle: { reject(error: unknown): void; resolve(): void } | undefined;
  const offer: UpdateOffer = {
    dismiss: vi.fn(),
    updateNow(save) {
      saves.push(save);
      return new Promise<void>((resolve, reject) => {
        settle = { reject, resolve };
      });
    },
    version,
  };
  return {
    offer,
    async reject(error: unknown) {
      settle?.reject(error);
      await Promise.resolve();
      await Promise.resolve();
    },
    saves,
  };
}

// A keyboard click, which the action root answers without a pointer press.
function press(element: HTMLElement) {
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 0 }));
}

let root: HTMLElement;
let host: HTMLElement;
let opener: HTMLButtonElement;
let actions: ActionRoot;
let layer: ModalLayer;
let state: UpdateOfferState;
const released = vi.fn();
const pause = vi.fn(() => released);
const save = vi.fn();

function mount(overrides: Partial<UpdateOfferCardContext> = {}) {
  return mountUpdateOfferCard(
    {
      actions,
      card: {
        content: () => CONTENT,
        families: { small: 400 },
        family: "small",
        frame: { close: CLOSE },
      },
      host,
      layer,
      pause,
      save,
      ...overrides,
    },
    state,
  );
}

const buttons = (card: ReturnType<typeof mount>) =>
  [...card.frame.card.querySelectorAll("button")].map(
    (button) => button.getAttribute("aria-label") ?? button.textContent,
  );

beforeEach(() => {
  root = document.createElement("div");
  host = document.createElement("div");
  opener = document.createElement("button");
  root.append(opener, host);
  document.body.append(root);
  actions = createActionRoot(
    {
      current: () => true,
      guard: { gate: createModalInputGate() },
      holdMs: 500,
      slopPx: () => 5,
    },
    root,
  );
  layer = createModalLayer(root);
  state = createUpdateOfferState({ failure: "retry" });
  opener.focus();
});

afterEach(() => {
  state.dispose();
  layer.dispose();
  actions.dispose();
  document.body.replaceChildren();
  vi.clearAllMocks();
});

describe("mountUpdateOfferCard", () => {
  it("opens on an offer with Cancel, Update now and the close control last, pausing play", () => {
    const card = mount();
    expect(card.isOpen()).toBe(false);
    expect(card.frame.element.hidden).toBe(true);
    state.offer(fakeOffer().offer);
    expect(card.isOpen()).toBe(true);
    expect(card.frame.element.hidden).toBe(false);
    expect(card.frame.card.getAttribute("role")).toBe("alertdialog");
    expect(card.frame.title.textContent).toBe("Update available");
    expect(buttons(card)).toEqual(["Cancel", "Update now", "Close"]);
    const [cancel, accept] = [...card.frame.footer.element.children];
    expect(cancel!.getAttribute("data-ui-button-role")).toBe("secondary");
    expect(accept!.getAttribute("data-ui-button-role")).toBe("primary");
    expect(pause).toHaveBeenCalledOnce();
    expect(released).not.toHaveBeenCalled();
    actions.assertBound(card.frame.element);
  });

  it("dismisses from Cancel and the close control, then releases play and restores focus", () => {
    const card = mount();
    for (const name of ["Cancel", "Close"]) {
      const { offer } = fakeOffer();
      state.offer(offer);
      const control = [...card.frame.card.querySelectorAll("button")].find(
        (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
      )!;
      press(control);
      expect(offer.dismiss).toHaveBeenCalledOnce();
      expect(card.isOpen()).toBe(false);
      expect(card.frame.element.hidden).toBe(true);
      expect(document.activeElement).toBe(opener);
    }
    expect(pause).toHaveBeenCalledTimes(2);
    expect(released).toHaveBeenCalledTimes(2);
  });

  it("dismisses on Escape through the modal layer", () => {
    const card = mount();
    const { offer } = fakeOffer();
    state.offer(offer);
    card.frame.card.dispatchEvent(
      new KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        code: "Escape",
        key: "Escape",
      }),
    );
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(card.isOpen()).toBe(false);
  });

  it("saves and switches on Update now, takes no input while switching and retries a failure", async () => {
    const card = mount();
    const pending = fakeOffer();
    state.offer(pending.offer);
    const accept = card.frame.footer.element.children[1] as HTMLButtonElement;
    press(accept);
    expect(pending.saves).toEqual([save]);
    expect(card.isOpen()).toBe(true);
    expect(card.frame.card.inert).toBe(true);
    press(accept);
    expect(pending.saves).toHaveLength(1);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await pending.reject(new Error("offline"));
    expect(card.frame.card.inert).toBe(false);
    expect(card.frame.title.textContent).toBe(UPDATE_OFFER_TEXT.failure);
    expect(released).not.toHaveBeenCalled();
    press(accept);
    expect(pending.saves).toHaveLength(2);
  });

  it("waits for the game's dim before showing the card and taking input, and releases it first", async () => {
    let ready = () => {};
    const order: string[] = [];
    const dim = vi.fn(() => ({
      ready: new Promise<void>((resolve) => {
        ready = resolve;
      }),
      release: () => order.push("dim"),
    }));
    released.mockImplementation(() => order.push("pause"));
    const card = mount({ dim });
    const { offer } = fakeOffer();
    state.offer(offer);
    expect(dim).toHaveBeenCalledOnce();
    expect(card.frame.element.hidden).toBe(false);
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(true);
    const cancel = card.frame.footer.element.children[0] as HTMLButtonElement;
    press(cancel);
    expect(offer.dismiss).not.toHaveBeenCalled();
    ready();
    await vi.waitFor(() => expect(card.frame.card.inert).toBe(false));
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(false);
    press(cancel);
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(order).toEqual(["dim", "pause"]);
    state.offer(fakeOffer("3").offer);
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(true);
    state.dismiss();
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(false);
    expect(order).toEqual(["dim", "pause", "dim", "pause"]);
    released.mockReset();
  });

  it("shows the game's words", () => {
    const text = { ...UPDATE_OFFER_TEXT, accept: "Restart", title: "New version" };
    const card = mount({ text });
    state.offer(fakeOffer().offer);
    expect(card.frame.title.textContent).toBe("New version");
    expect(buttons(card)).toEqual(["Cancel", "Restart", "Close"]);
  });

  it("closes, releases play and removes the card on dispose", () => {
    const card = mount();
    state.offer(fakeOffer().offer);
    card.dispose();
    card.dispose();
    expect(released).toHaveBeenCalledOnce();
    expect(host.contains(card.frame.element)).toBe(false);
    state.offer(fakeOffer("3").offer);
    expect(pause).toHaveBeenCalledOnce();
  });
});
