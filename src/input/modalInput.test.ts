import { describe, expect, it } from "vitest";

import { createModalInputGate } from "./modalInput.ts";

describe("createModalInputGate", () => {
  it("allows only the top modal and restores the previous owner after nested close", () => {
    const gate = createModalInputGate();
    expect(gate.accepts()).toBe(true);
    const card = gate.open();
    expect([gate.accepts(), card.accepts()]).toEqual([false, true]);
    const question = gate.open();
    expect([gate.accepts(), card.accepts(), question.accepts()]).toEqual([false, false, true]);
    question.close();
    expect([gate.accepts(), card.accepts(), question.accepts()]).toEqual([false, true, false]);
    card.close();
    expect([gate.accepts(), card.accepts()]).toEqual([true, false]);
  });

  it("keeps a pinned scope on top, opening later scopes directly beneath the lowest pin", () => {
    const gate = createModalInputGate();
    const card = gate.open();
    const update = gate.open({ pinned: true });
    const question = gate.open();
    expect([card.accepts(), question.accepts(), update.accepts()]).toEqual([false, false, true]);
    const notice = gate.open({ pinned: true });
    expect([update.accepts(), notice.accepts()]).toEqual([false, true]);
    notice.close();
    update.close();
    expect([card.accepts(), question.accepts()]).toEqual([false, true]);
    question.close();
    expect(card.accepts()).toBe(true);
    const next = gate.open();
    expect([card.accepts(), next.accepts()]).toEqual([false, true]);
  });

  it("rejects held underlying and modal gestures across open and close, including out-of-order close", () => {
    const gate = createModalInputGate();
    const heldUnder = gate.capture();
    const card = gate.open();
    const heldCard = card.capture();
    const question = gate.open();
    const heldQuestion = question.capture();
    card.close();
    expect(question.accepts()).toBe(true);
    expect(heldQuestion()).toBe(false);
    question.close();
    expect(gate.accepts()).toBe(true);
    expect([heldUnder(), heldCard(), heldQuestion()]).toEqual([false, false, false]);
    expect(gate.capture()()).toBe(true);
  });

  it("notifies held-control resets on changes and ignores repeated closes and unsubscribed listeners", () => {
    const gate = createModalInputGate();
    let resets = 0;
    const unsubscribe = gate.subscribe(() => {
      resets += 1;
    });
    const modal = gate.open();
    modal.close();
    modal.close();
    expect(resets).toBe(3);
    unsubscribe();
    gate.open();
    expect(resets).toBe(3);
  });
});
