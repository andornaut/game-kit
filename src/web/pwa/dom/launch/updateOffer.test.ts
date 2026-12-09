import { afterEach, describe, expect, it, type Mock, vi } from "vitest";

import { ObsoleteUpdateOfferError, type UpdateOffer } from "../../index.ts";
import { createUpdateOfferState, type UpdateOfferSnapshot } from "./updateOffer.ts";

interface FakeOffer extends UpdateOffer {
  readonly dismiss: Mock<() => void>;
  readonly saves: (() => void | PromiseLike<void>)[];
  reject(error: unknown): Promise<void>;
  resolve(): Promise<void>;
}

function fakeOffer(version: string): FakeOffer {
  const saves: (() => void | PromiseLike<void>)[] = [];
  let settle: { reject(error: unknown): void; resolve(): void } | undefined;
  const flush = async () => {
    await Promise.resolve();
    await Promise.resolve();
  };
  return {
    dismiss: vi.fn<() => void>(),
    async reject(error) {
      settle?.reject(error);
      await flush();
    },
    async resolve() {
      settle?.resolve();
      await flush();
    },
    saves,
    updateNow(save) {
      saves.push(save);
      return new Promise<void>((resolve, reject) => {
        settle = { reject, resolve };
      });
    },
    version,
  };
}

const hidden = { acceptFailed: false, accepting: false, version: undefined, visible: false };
const shown = (version: string, more: Partial<UpdateOfferSnapshot> = {}) => ({
  acceptFailed: false,
  accepting: false,
  version,
  visible: true,
  ...more,
});

function watch(state: ReturnType<typeof createUpdateOfferState>): UpdateOfferSnapshot[] {
  const seen: UpdateOfferSnapshot[] = [];
  state.subscribe((snapshot) => seen.push(snapshot));
  return seen;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createUpdateOfferState", () => {
  it("replays the current snapshot and publishes each change once", () => {
    const state = createUpdateOfferState();
    const seen = watch(state);
    const first = fakeOffer("2");
    state.offer(first);
    state.offer(first);
    const save = () => undefined;
    state.accept(save);
    state.accept(save);
    expect(first.saves).toEqual([save]);
    expect(seen).toEqual([hidden, shown("2"), shown("2", { accepting: true })]);
    const late = vi.fn();
    state.subscribe(late);
    expect(late).toHaveBeenCalledExactlyOnceWith(shown("2", { accepting: true }));
    expect(state.current()).toBe(seen[2]);
  });

  it("ignores accept and dismiss with no offer, and dismiss while accepting", () => {
    const state = createUpdateOfferState();
    const seen = watch(state);
    state.accept(() => undefined);
    state.dismiss();
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    state.dismiss();
    expect(offer.dismiss).not.toHaveBeenCalled();
    expect(seen.at(-1)).toEqual(shown("2", { accepting: true }));
  });

  it("dismisses the offer and closes the prompt", () => {
    const state = createUpdateOfferState({ failure: "retry" });
    const seen = watch(state);
    const offer = fakeOffer("2");
    state.offer(offer);
    state.dismiss();
    expect(offer.dismiss).toHaveBeenCalledOnce();
    expect(seen).toEqual([hidden, shown("2"), hidden]);
  });

  it("keeps the prompt accepting after success by default", async () => {
    const state = createUpdateOfferState();
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    await offer.resolve();
    expect(state.current()).toEqual(shown("2", { accepting: true }));
  });

  it("hides a still current offer after success without dismissing it", async () => {
    const state = createUpdateOfferState({ success: "hide" });
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    await offer.resolve();
    expect(state.current()).toEqual(hidden);
    expect(offer.dismiss).not.toHaveBeenCalled();

    const replaced = fakeOffer("3");
    state.offer(replaced);
    state.accept(() => undefined);
    const newer = fakeOffer("4");
    state.offer(newer);
    await replaced.resolve();
    expect(state.current()).toEqual(shown("4"));
  });

  it("closes on an obsolete error for the same current version only", async () => {
    const state = createUpdateOfferState();
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    await offer.reject(new ObsoleteUpdateOfferError("3"));
    expect(state.current()).toEqual(shown("2"));

    state.accept(() => undefined);
    await offer.reject(new ObsoleteUpdateOfferError("2"));
    expect(state.current()).toEqual(hidden);
    expect(offer.dismiss).not.toHaveBeenCalled();
  });

  it("keeps a newer offer on an obsolete error for the replaced one", async () => {
    const state = createUpdateOfferState({ failure: "retry" });
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    state.offer(fakeOffer("3"));
    expect(state.current()).toEqual(shown("3", { accepting: true }));
    await offer.reject(new ObsoleteUpdateOfferError("2"));
    expect(state.current()).toEqual(shown("3"));
  });

  it("hides a current offer on failure by default and reports the error", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const state = createUpdateOfferState();
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    const error = new Error("activate");
    await offer.reject(error);
    expect(state.current()).toEqual(hidden);
    expect(warn).toHaveBeenCalledExactlyOnceWith("Update now could not switch builds.", error);
    expect(offer.dismiss).not.toHaveBeenCalled();
  });

  it("keeps a replacing offer when the replaced one fails with hide", async () => {
    const failed = vi.fn();
    const state = createUpdateOfferState({ onAcceptFailure: failed });
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    state.offer(fakeOffer("3"));
    await offer.reject(new Error("activate"));
    expect(state.current()).toEqual(shown("3"));
    expect(failed).toHaveBeenCalledOnce();
  });

  it("keeps the offer for a retry and clears acceptFailed on accept and on a new offer", async () => {
    const failed = vi.fn();
    const state = createUpdateOfferState({ failure: "retry", onAcceptFailure: failed });
    const seen = watch(state);
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    await offer.reject(new Error("activate"));
    expect(state.current()).toEqual(shown("2", { acceptFailed: true }));
    state.accept(() => undefined);
    expect(state.current()).toEqual(shown("2", { accepting: true }));
    await offer.reject(new Error("again"));
    state.offer(fakeOffer("3"));
    expect(
      seen.map(({ acceptFailed, accepting, version }) => [version, accepting, acceptFailed]),
    ).toEqual([
      [undefined, false, false],
      ["2", false, false],
      ["2", true, false],
      ["2", false, true],
      ["2", true, false],
      ["2", false, true],
      ["3", false, false],
    ]);
    expect(offer.saves).toHaveLength(2);
    expect(failed).toHaveBeenCalledTimes(2);
  });

  it("drops an offer while accepting when asked", async () => {
    const state = createUpdateOfferState({ offerWhileAccepting: "drop" });
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    state.offer(fakeOffer("3"));
    expect(state.current()).toEqual(shown("2", { accepting: true }));
    await offer.reject(new ObsoleteUpdateOfferError("3"));
    state.offer(fakeOffer("4"));
    expect(state.current()).toEqual(shown("4"));
  });

  it("reports failure after publishing and logs a throwing failure callback", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const order: string[] = [];
    const state = createUpdateOfferState({
      failure: "retry",
      onAcceptFailure() {
        order.push(`failure ${String(state.current().acceptFailed)}`);
        throw new Error("hook");
      },
    });
    state.subscribe(({ acceptFailed }) => order.push(`snapshot ${String(acceptFailed)}`));
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    await offer.reject(new Error("activate"));
    expect(order.slice(-2)).toEqual(["snapshot true", "failure true"]);
    expect(log).toHaveBeenCalledOnce();
  });

  it("settles a synchronous updateNow throw as a failure", () => {
    const failed = vi.fn();
    const state = createUpdateOfferState({ onAcceptFailure: failed });
    const error = new Error("sync");
    state.offer({
      dismiss() {},
      updateNow() {
        throw error;
      },
      version: "2",
    });
    state.accept(() => undefined);
    expect(failed).toHaveBeenCalledExactlyOnceWith(error);
    expect(state.current()).toEqual(hidden);
  });

  it("does not start a switch a listener superseded or disposed at accept start", () => {
    const state = createUpdateOfferState();
    const offer = fakeOffer("2");
    const newer = fakeOffer("3");
    state.offer(offer);
    const stop = state.subscribe(({ accepting }) => {
      if (accepting) {
        state.offer(newer);
      }
    });
    const seen = watch(state);
    state.accept(() => undefined);
    expect(offer.saves).toHaveLength(0);
    expect(state.current()).toEqual(shown("3"));
    expect(seen).toEqual([shown("2"), shown("3", { accepting: true }), shown("3")]);
    stop();

    const disposing = createUpdateOfferState();
    const third = fakeOffer("4");
    disposing.offer(third);
    disposing.subscribe(({ accepting }) => {
      if (accepting) {
        disposing.dispose();
      }
    });
    disposing.accept(() => undefined);
    expect(third.saves).toHaveLength(0);
    expect(disposing.current()).toEqual(hidden);
  });

  it("delivers the newest snapshot after a reentrant change and survives a throwing listener", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const state = createUpdateOfferState();
    state.subscribe(({ version }) => {
      if (version === "2") {
        throw new Error("observer");
      }
    });
    state.subscribe(({ version }) => {
      if (version === "2") {
        state.offer(fakeOffer("3"));
      }
    });
    const seen = watch(state);
    state.offer(fakeOffer("2"));
    expect(seen.map(({ version }) => version)).toEqual([undefined, "3"]);
    expect(log).toHaveBeenCalledOnce();
  });

  it("ignores calls and settlements after disposal", async () => {
    const failed = vi.fn();
    const state = createUpdateOfferState({ failure: "retry", onAcceptFailure: failed });
    const seen = watch(state);
    const offer = fakeOffer("2");
    state.offer(offer);
    state.accept(() => undefined);
    state.dispose();
    await offer.reject(new Error("late"));
    state.offer(fakeOffer("3"));
    state.dismiss();
    const late = vi.fn();
    state.subscribe(late)();
    expect(seen).toHaveLength(3);
    expect(failed).not.toHaveBeenCalled();
    expect(late).not.toHaveBeenCalled();
    expect(state.current()).toEqual(hidden);
  });
});
