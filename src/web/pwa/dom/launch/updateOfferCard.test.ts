// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createModalInputGate } from "../../../../input/modalInput.ts";
import { createRequiredLoading } from "../../../../load/loadingAttempts.ts";
import { MODAL_FRAME } from "../../../../ui/layout/modalFrame.ts";
import { type ActionRoot, createActionRoot } from "../../../ui/dom/controls/actionRoot.ts";
import { createModalLayer, type ModalLayer } from "../../../ui/dom/dialogs/modalLayer.ts";
import { PAGE_BACK_EVENT, UPDATE_OFFER_TEXT, type UpdateOffer } from "../../index.ts";
import { routePageBack } from "../pageBackNavigation.ts";
import { createUpdateOfferState, type UpdateOfferState } from "./updateOffer.ts";
import {
  followUpdateOffer,
  mountUpdateOfferCard,
  type UpdateOfferCardContext,
  type UpdateOfferFollowContext,
  type UpdateOfferReveal,
} from "./updateOfferCard.ts";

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

// The game's required loading over one boot lease the test finishes and starts again.
function bootLoading(initial: "loading" | "ready" = "loading") {
  let status = initial;
  const loading = createRequiredLoading([{ retry: () => {}, status: () => status }]);
  return {
    loading,
    set(next: "loading" | "ready") {
      status = next;
      loading.invalidate();
    },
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
// The host of the page's back navigation, where it dispatches PAGE_BACK_EVENT.
let page: EventTarget;
let mounted: ReturnType<typeof mountUpdateOfferCard>[];
// Required loading with nothing to load, ready from the start.
let loaded: ReturnType<typeof createRequiredLoading>;
const released = vi.fn();
const pause = vi.fn(() => released);
const save = vi.fn();

// One Back the page's back navigation keeps on the game, routed as it routes it.
const backPress = (target: EventTarget = page) => routePageBack(target);

function mount(overrides: Partial<UpdateOfferCardContext> = {}) {
  const card = mountUpdateOfferCard(
    {
      actions,
      back: page,
      card: {
        content: () => CONTENT,
        families: { small: 400 },
        family: "small",
        frame: { close: CLOSE },
      },
      host,
      layer,
      loading: loaded,
      pause,
      save,
      ...overrides,
    },
    state,
  );
  mounted.push(card);
  return card;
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
  page = new EventTarget();
  loaded = createRequiredLoading();
  mounted = [];
  opener.focus();
});

afterEach(() => {
  for (const card of mounted) {
    card.dispose();
  }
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

  it("cancels the offer from each dismissal: Cancel, the X, Escape and back", () => {
    const card = mount();
    const named = (name: string) =>
      [...card.frame.card.querySelectorAll("button")].find(
        (button) => (button.getAttribute("aria-label") ?? button.textContent) === name,
      )!;
    const dismissals: Record<string, () => void> = {
      back: () => backPress(),
      cancel: () => press(named(UPDATE_OFFER_TEXT.cancel)),
      close: () => press(named(UPDATE_OFFER_TEXT.close)),
      escape: () =>
        card.frame.card.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape" }),
        ),
    };
    expect(named(UPDATE_OFFER_TEXT.cancel).textContent).toBe("Cancel");
    for (const [name, dismiss] of Object.entries(dismissals)) {
      const { offer } = fakeOffer(name);
      state.offer(offer);
      dismiss();
      expect({ dismissed: vi.mocked(offer.dismiss).mock.calls.length, name }).toEqual({
        dismissed: 1,
        name,
      });
      expect(card.isOpen()).toBe(false);
    }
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

  it("closes on Update now while it saves and switches, then reopens a failure for a retry", async () => {
    const card = mount();
    const pending = fakeOffer();
    state.offer(pending.offer);
    const accept = card.frame.footer.element.children[1] as HTMLButtonElement;
    accept.focus();
    press(accept);
    expect(pending.saves).toEqual([save]);
    expect(card.isOpen()).toBe(false);
    expect(card.frame.element.hidden).toBe(true);
    expect(released).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
    press(accept);
    expect(pending.saves).toHaveLength(1);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await pending.reject(new Error("offline"));
    expect(card.isOpen()).toBe(true);
    expect(card.frame.element.hidden).toBe(false);
    expect(card.frame.card.inert).toBe(false);
    expect(card.frame.title.textContent).toBe(UPDATE_OFFER_TEXT.failure);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(buttons(card)).toEqual([
      UPDATE_OFFER_TEXT.cancel,
      UPDATE_OFFER_TEXT.accept,
      UPDATE_OFFER_TEXT.close,
    ]);
    expect(
      [...card.frame.card.querySelectorAll("button")].filter(
        (button) => button.disabled || button.getAttribute("aria-disabled") === "true",
      ),
    ).toEqual([]);
    press(accept);
    expect(pending.saves).toHaveLength(2);
  });

  it("pauses on the opener's focus, then notifies its input gate with the focus in the card", () => {
    const input = createModalInputGate();
    const order: [string, Element | null][] = [];
    let listening = false;
    input.subscribe(() => {
      if (listening) {
        order.push(["input", document.activeElement]);
      }
    });
    listening = true;
    pause.mockImplementationOnce(() => {
      order.push(["pause", document.activeElement]);
      return released;
    });
    const card = mount({ input });
    state.offer(fakeOffer().offer);
    expect(order.map(([step]) => step)).toEqual(["pause", "input"]);
    expect(order[0]![1]).toBe(opener);
    expect(card.frame.card.contains(order[1]![1]!)).toBe(true);
    state.dismiss();
    expect(document.activeElement).toBe(opener);
  });

  it("notifies its input gate at open while the dim is pending, and takes the focus once shown", async () => {
    let ready = () => {};
    const input = createModalInputGate();
    const card = mount({
      dim: () => ({
        ready: new Promise<void>((resolve) => {
          ready = resolve;
        }),
        release: () => {},
      }),
      input,
    });
    const seen: { readonly focus: Element | null; readonly pending: boolean }[] = [];
    let listening = false;
    input.subscribe(() => {
      if (listening) {
        seen.push({
          focus: document.activeElement,
          pending: card.frame.card.hasAttribute("data-ui-pending"),
        });
      }
    });
    listening = true;
    state.offer(fakeOffer().offer);
    expect(seen).toEqual([{ focus: opener, pending: true }]);
    ready();
    await vi.waitFor(() => expect(card.frame.card.contains(document.activeElement)).toBe(true));
    state.dismiss();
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

  it("stays on top of a card the game opens while it shows, and back cancels it first", () => {
    const input = createModalInputGate();
    const card = mount({ input });
    const { offer } = fakeOffer();
    state.offer(offer);
    const station = document.createElement("div");
    const dialog = document.createElement("section");
    const trade = document.createElement("button");
    dialog.append(trade);
    station.append(dialog);
    root.append(station);
    const closeStation = layer.open({ focus: trade }, dialog);
    expect(card.frame.card.contains(document.activeElement)).toBe(true);
    expect(station.inert).toBe(true);
    backPress();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(card.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trade);
    closeStation();
    expect(document.activeElement).toBe(opener);
  });

  it("opens over the top card without pinning when asked", () => {
    const card = mount({ pinned: false });
    state.offer(fakeOffer().offer);
    const station = document.createElement("div");
    const dialog = document.createElement("section");
    station.append(dialog);
    root.append(station);
    const closeStation = layer.open({}, dialog);
    expect(document.activeElement).toBe(dialog);
    closeStation();
    expect(card.frame.card.contains(document.activeElement)).toBe(true);
  });

  it("cancels the offer on Back before the game's listeners, whenever the game added them", () => {
    const earlier = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, earlier);
    page.addEventListener(PAGE_BACK_EVENT, earlier, true);
    const card = mount();
    const later = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, later);
    page.addEventListener(PAGE_BACK_EVENT, later, true);
    const { offer } = fakeOffer();
    state.offer(offer);
    backPress();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(earlier).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
    expect(card.isOpen()).toBe(false);
    backPress();
    expect(earlier).toHaveBeenCalledTimes(2);
    expect(later).toHaveBeenCalledTimes(2);
  });

  it("cancels the offer and its reveal on back while the card waits for the game's dim", async () => {
    const order: string[] = [];
    released.mockImplementation(() => order.push("pause"));
    const later = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, later, true);
    const card = mount({
      dim: () => ({ ready: new Promise(() => {}), release: () => order.push("dim") }),
      input: createModalInputGate(),
    });
    const { offer } = fakeOffer();
    state.offer(offer);
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(true);
    expect(card.frame.card.inert).toBe(true);
    backPress();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(later).not.toHaveBeenCalled();
    expect(card.isOpen()).toBe(false);
    expect(card.frame.element.hidden).toBe(true);
    expect(card.frame.card.hasAttribute("data-ui-pending")).toBe(false);
    expect(order).toEqual(["dim", "pause"]);
    released.mockReset();
  });

  it("cancels the offer on back while the game holds the card's input under a pinned scope", () => {
    const later = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, later, true);
    const input = createModalInputGate();
    const card = mount({ input });
    const { offer } = fakeOffer();
    state.offer(offer);
    const holding = input.open({ pinned: true });
    expect(card.frame.card.inert).toBe(true);
    backPress();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(later).not.toHaveBeenCalled();
    expect(card.isOpen()).toBe(false);
    holding.close();
  });

  it("holds an offer made while the game loads, with no card, pause or dim, and opens it once ready", () => {
    const boot = bootLoading();
    const dim = vi.fn(() => ({ ready: Promise.resolve(), release: () => {} }));
    const card = mount({ dim, loading: boot.loading });
    const { offer } = fakeOffer();
    state.offer(offer);
    expect(card.isOpen()).toBe(false);
    expect(card.frame.element.hidden).toBe(true);
    expect(pause).not.toHaveBeenCalled();
    expect(dim).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
    boot.set("ready");
    expect(card.isOpen()).toBe(true);
    expect(card.frame.element.hidden).toBe(false);
    expect(pause).toHaveBeenCalledOnce();
    expect(dim).toHaveBeenCalledOnce();
    expect(offer.dismiss).not.toHaveBeenCalled();
  });

  it("leaves Back to the game's loading rules while an offer is held, cancelling nothing", () => {
    const boot = bootLoading();
    const game = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, game);
    const card = mount({ loading: boot.loading });
    const { offer } = fakeOffer();
    state.offer(offer);
    backPress();
    expect(game).toHaveBeenCalledOnce();
    expect(offer.dismiss).not.toHaveBeenCalled();
    expect(state.current().visible).toBe(true);
    boot.set("ready");
    expect(card.isOpen()).toBe(true);
    backPress();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(game).toHaveBeenCalledOnce();
  });

  it("never opens an offer withdrawn while held, and opens the one current once ready", () => {
    const boot = bootLoading();
    const card = mount({ loading: boot.loading });
    state.offer(fakeOffer().offer);
    state.dismiss();
    boot.set("ready");
    expect(card.isOpen()).toBe(false);
    expect(pause).not.toHaveBeenCalled();
    boot.set("loading");
    const replaced = fakeOffer("2");
    const current = fakeOffer("3");
    state.offer(replaced.offer);
    state.offer(current.offer);
    boot.set("ready");
    expect(card.isOpen()).toBe(true);
    expect(pause).toHaveBeenCalledOnce();
    press(card.frame.footer.element.children[1] as HTMLButtonElement);
    expect(current.saves).toEqual([save]);
    expect(replaced.saves).toEqual([]);
  });

  it("opens an offer made after loading finishes at once", () => {
    const boot = bootLoading();
    const card = mount({ loading: boot.loading });
    boot.set("ready");
    expect(pause).not.toHaveBeenCalled();
    state.offer(fakeOffer().offer);
    expect(card.isOpen()).toBe(true);
    expect(pause).toHaveBeenCalledOnce();
  });

  it("closes an open card, keeping the offer, while required loading runs again", () => {
    const boot = bootLoading("ready");
    const card = mount({ loading: boot.loading });
    const { offer } = fakeOffer();
    state.offer(offer);
    boot.set("loading");
    expect(card.isOpen()).toBe(false);
    expect(released).toHaveBeenCalledOnce();
    expect(offer.dismiss).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(opener);
    boot.set("ready");
    expect(card.isOpen()).toBe(true);
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it("swallows back while Update now switches with the card closed, which leaves the offer", async () => {
    // A game listener added before the card, capture included, never sees it.
    const later = vi.fn();
    page.addEventListener(PAGE_BACK_EVENT, later, true);
    page.addEventListener(PAGE_BACK_EVENT, later);
    const card = mount();
    const pending = fakeOffer();
    state.offer(pending.offer);
    press(card.frame.footer.element.children[1] as HTMLButtonElement);
    expect(card.isOpen()).toBe(false);
    backPress();
    expect(pending.offer.dismiss).not.toHaveBeenCalled();
    expect(later).not.toHaveBeenCalled();
    expect(state.current().visible).toBe(true);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await pending.reject(new Error("offline"));
    backPress();
    expect(pending.offer.dismiss).toHaveBeenCalledOnce();
    expect(card.isOpen()).toBe(false);
    expect(later).not.toHaveBeenCalled();
  });

  it("requires the page back target and required loading, so no game can leave either out", () => {
    const context = {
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
    };
    // @ts-expect-error back is required.
    expect(() => mountUpdateOfferCard({ ...context, loading: loaded }, state)).toThrow(TypeError);
    // @ts-expect-error loading is required.
    expect(() => mountUpdateOfferCard({ ...context, back: page }, state)).toThrow(TypeError);
    expect(host.children).toHaveLength(0);
    expect(() =>
      mountUpdateOfferCard(
        { ...context, back: undefined as unknown as EventTarget, loading: loaded },
        state,
      ),
    ).toThrow(TypeError);
  });

  it("lays the card out with the game's title and body outset geometry", () => {
    const heights = (parts?: UpdateOfferCardContext["card"]["parts"]) => {
      const card = mount({
        card: {
          content: () => CONTENT,
          families: { small: 400 },
          family: "small",
          frame: { close: CLOSE },
          ...(parts === undefined ? {} : { parts }),
        },
      });
      state.offer(fakeOffer().offer);
      const height = card.frame.card.style.getPropertyValue("--ui-modal-card-height");
      state.dismiss();
      card.dispose();
      return Number.parseFloat(height);
    };
    const plain = heights();
    const parts = vi.fn(() => ({ bodyOutset: 12, title: { inset: MODAL_FRAME.padding } }));
    expect(heights(parts)).toBeGreaterThan(plain);
    expect(parts).toHaveBeenCalled();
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

// A game's card that records the follower's calls.
function fakeCard() {
  const calls: string[] = [];
  let accepting = true;
  let follower: ReturnType<typeof followUpdateOffer> | undefined;
  let reveal: UpdateOfferReveal | undefined;
  return {
    calls,
    card: (created: ReturnType<typeof followUpdateOffer>) => {
      follower = created;
      return {
        accepts: () => accepting,
        close: () => calls.push("close"),
        open(title: string, shown: UpdateOfferReveal | undefined) {
          reveal = shown;
          calls.push(`open ${title}${shown === undefined ? "" : " revealing"}`);
        },
        refresh: () => calls.push("refresh"),
        setTitle: (title: string) => calls.push(`title ${title}`),
      };
    },
    follower: () => follower!,
    reveal: () => reveal,
    setAccepting(next: boolean) {
      accepting = next;
    },
  };
}

describe("followUpdateOffer", () => {
  let offers: UpdateOfferState;
  let fake: ReturnType<typeof fakeCard>;
  let order: string[];
  let target: EventTarget;

  const follow = (overrides: Partial<UpdateOfferFollowContext> = {}) =>
    followUpdateOffer(
      {
        back: target,
        card: fake.card,
        loading: createRequiredLoading(),
        pause: () => {
          order.push("pause");
          return () => order.push("release");
        },
        save,
        ...overrides,
      },
      offers,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    offers = createUpdateOfferState({ failure: "retry" });
    fake = fakeCard();
    order = fake.calls;
    target = new EventTarget();
  });

  afterEach(() => {
    offers.dispose();
    vi.useRealTimers();
  });

  it("gives the card its follower and opens it on an offer, pausing play first", () => {
    const follower = follow();
    expect(fake.follower()).toBe(follower);
    expect(follower.isOpen()).toBe(false);
    expect(order).toEqual([]);
    offers.offer(fakeOffer().offer);
    expect(follower.isOpen()).toBe(true);
    expect(order).toEqual(["pause", "open Update available", "refresh"]);
    expect(follower.acts()).toBe(true);
  });

  it("opens at once for an offer already visible", () => {
    offers.offer(fakeOffer().offer);
    expect(follow().isOpen()).toBe(true);
    expect(order[0]).toBe("pause");
  });

  it("closes the card, then releases the dim, then the pause, when the offer goes", () => {
    const dim = { ready: Promise.resolve(), release: () => order.push("undim") };
    const follower = follow({ dim: () => dim });
    offers.offer(fakeOffer().offer);
    order.length = 0;
    follower.dismiss();
    expect(follower.isOpen()).toBe(false);
    expect(order).toEqual(["close", "undim", "release"]);
  });

  it("reveals the card once the game's dim is ready, and only then does Update now act", async () => {
    let paint = () => {};
    const ready = new Promise<void>((resolve) => {
      paint = resolve;
    });
    fake.setAccepting(false);
    const follower = follow({ dim: () => ({ ready, release: () => order.push("undim") }) });
    const { offer } = fakeOffer();
    offers.offer(offer);
    expect(order).toEqual(["pause", "open Update available revealing", "refresh"]);
    let revealed: boolean | undefined;
    void fake.reveal()!.revealed.then((shown) => {
      revealed = shown;
    });
    expect(follower.acts()).toBe(false);
    follower.accept();
    expect(offers.current().accepting).toBe(false);
    setTimeout(paint, 100);
    await vi.advanceTimersByTimeAsync(100);
    expect(revealed).toBe(true);
    fake.setAccepting(true);
    expect(follower.acts()).toBe(true);
    follower.accept();
    expect(offers.current().accepting).toBe(true);
    expect(offer.dismiss).not.toHaveBeenCalled();
  });

  it("cancels the offer and its pending reveal on dismiss and on back before the card shows", async () => {
    fake.setAccepting(false);
    const follower = follow({
      dim: () => ({ ready: new Promise(() => {}), release: () => order.push("undim") }),
    });
    const reveals = [() => follower.dismiss(), () => routePageBack(target)].map((dismiss) => {
      const { offer } = fakeOffer();
      offers.offer(offer);
      const reveal = fake.reveal()!;
      order.length = 0;
      dismiss();
      expect(offer.dismiss).toHaveBeenCalledOnce();
      expect(order).toEqual(["close", "undim", "release"]);
      return reveal.revealed;
    });
    expect(await Promise.all(reveals)).toEqual([false, false]);
  });

  it("cancels a pending reveal when the offer goes first, counting a failed dim as ready", async () => {
    let fail: (error: unknown) => void = () => {};
    const follow = () =>
      followUpdateOffer(
        {
          back: target,
          card: fake.card,
          dim: () => ({
            ready: new Promise((_resolve, reject) => {
              fail = reject;
            }),
            release: () => order.push("undim"),
          }),
          loading: createRequiredLoading(),
          pause: () => () => order.push("release"),
          save,
        },
        offers,
      );
    follow();
    offers.offer(fakeOffer().offer);
    const first = fake.reveal()!;
    offers.dismiss();
    expect(await first.revealed).toBe(false);
    offers.offer(fakeOffer("3").offer);
    fail(new Error("no paint"));
    expect(await fake.reveal()!.revealed).toBe(true);
  });

  it("closes the card on Update now, releasing its dim and pause, and reopens a failure", async () => {
    const follower = follow({
      dim: () => ({ ready: Promise.resolve(), release: () => order.push("undim") }),
    });
    const pending = fakeOffer();
    offers.offer(pending.offer);
    await Promise.resolve();
    order.length = 0;
    follower.accept();
    expect(pending.saves).toEqual([save]);
    expect(order).toEqual(["close", "undim", "release"]);
    expect(follower.isOpen()).toBe(false);
    expect(follower.acts()).toBe(false);
    follower.accept();
    follower.dismiss();
    expect(pending.saves).toHaveLength(1);
    expect(pending.offer.dismiss).not.toHaveBeenCalled();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    order.length = 0;
    await pending.reject(new Error("offline"));
    expect(order).toEqual(["pause", `open ${UPDATE_OFFER_TEXT.failure} revealing`, "refresh"]);
    expect(follower.isOpen()).toBe(true);
    await fake.reveal()!.revealed;
    follower.accept();
    expect(pending.saves).toHaveLength(2);
  });

  it("swallows back while Update now switches, and leaves it to the game once the offer goes", async () => {
    offers.dispose();
    offers = createUpdateOfferState({ failure: "hide" });
    // The game's listener and route, both registered before the follower.
    const earlier = vi.fn();
    const route = vi.fn();
    target.addEventListener(PAGE_BACK_EVENT, earlier, true);
    const follower = follow();
    const pending = fakeOffer();
    offers.offer(pending.offer);
    follower.accept();
    routePageBack(target);
    routePageBack(target, route);
    expect(earlier).not.toHaveBeenCalled();
    expect(route).not.toHaveBeenCalled();
    expect(pending.offer.dismiss).not.toHaveBeenCalled();
    expect(offers.current().visible).toBe(true);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await pending.reject(new Error("offline"));
    expect(follower.isOpen()).toBe(false);
    routePageBack(target);
    routePageBack(target, route);
    expect(earlier).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledOnce();
  });

  it("uses the game's titles", async () => {
    follow({ text: { failure: "Nope", title: "New version" } });
    const pending = fakeOffer();
    offers.offer(pending.offer);
    offers.accept(save);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await pending.reject(new Error("offline"));
    expect(order).toContain("open New version");
    expect(order).toContain("open Nope");
  });

  it("cancels the open offer on back, input held or not, and leaves back to the game otherwise", () => {
    // Game listeners added before and after the follower, capture included, and a game route
    // never see back over the offer.
    const earlier = vi.fn();
    const later = vi.fn();
    const route = vi.fn();
    target.addEventListener(PAGE_BACK_EVENT, earlier, true);
    target.addEventListener(PAGE_BACK_EVENT, earlier);
    const follower = follow();
    target.addEventListener(PAGE_BACK_EVENT, later, true);
    routePageBack(target);
    routePageBack(target, route);
    expect(earlier).toHaveBeenCalledTimes(2);
    expect(later).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledOnce();
    for (const accepting of [false, true]) {
      fake.setAccepting(accepting);
      for (const back of [() => routePageBack(target), () => routePageBack(target, route)]) {
        const { offer } = fakeOffer();
        offers.offer(offer);
        back();
        expect(offer.dismiss).toHaveBeenCalledOnce();
        expect(follower.isOpen()).toBe(false);
      }
    }
    expect(earlier).toHaveBeenCalledTimes(2);
    expect(later).toHaveBeenCalledOnce();
    expect(route).toHaveBeenCalledOnce();
    follower.dispose();
    routePageBack(target);
    expect(earlier).toHaveBeenCalledTimes(4);
    expect(later).toHaveBeenCalledTimes(2);
  });

  it("requires the page back target and required loading, so no game can leave either out", () => {
    const loading = createRequiredLoading();
    const card = { card: fake.card, pause: () => () => {}, save };
    // @ts-expect-error back is required.
    expect(() => followUpdateOffer({ ...card, loading }, offers)).toThrow(TypeError);
    // @ts-expect-error loading is required.
    expect(() => followUpdateOffer({ ...card, back: target }, offers)).toThrow(TypeError);
    expect(fake.follower()).toBeUndefined();
  });

  it("holds the offer while loading, where neither dismiss nor back reaches it, then opens it", () => {
    const boot = bootLoading();
    const route = vi.fn();
    const follower = follow({ loading: boot.loading });
    const { offer } = fakeOffer();
    offers.offer(offer);
    follower.dismiss();
    routePageBack(target, route);
    expect(route).toHaveBeenCalledOnce();
    expect(offer.dismiss).not.toHaveBeenCalled();
    expect(follower.isOpen()).toBe(false);
    expect(order).toEqual([]);
    boot.set("ready");
    expect(order).toEqual(["pause", "open Update available", "refresh"]);
    follower.dispose();
    boot.set("loading");
    boot.set("ready");
    expect(order).toEqual(["pause", "open Update available", "refresh", "close", "release"]);
  });

  it("closes an open card and releases its dim and pause on dispose, then follows no more", async () => {
    const follower = follow({
      dim: () => ({ ready: new Promise(() => {}), release: () => order.push("undim") }),
    });
    offers.offer(fakeOffer().offer);
    const reveal = fake.reveal()!;
    order.length = 0;
    follower.dispose();
    follower.dispose();
    expect(order).toEqual(["close", "undim", "release"]);
    expect(await reveal.revealed).toBe(false);
    offers.dismiss();
    offers.offer(fakeOffer("3").offer);
    expect(order).toEqual(["close", "undim", "release"]);
    expect(follower.isOpen()).toBe(false);
  });

  it("stops following when the card's open disposes it", () => {
    let follower: ReturnType<typeof followUpdateOffer> | undefined;
    offers.offer(fakeOffer().offer);
    followUpdateOffer(
      {
        back: target,
        card: (created) => {
          follower = created;
          return {
            accepts: () => true,
            close: () => order.push("close"),
            open: () => follower!.dispose(),
            setTitle: () => {},
          };
        },
        loading: createRequiredLoading(),
        pause: () => () => order.push("release"),
        save,
      },
      offers,
    );
    expect(order).toEqual(["close", "release"]);
    offers.dismiss();
    expect(order).toEqual(["close", "release"]);
  });
});
