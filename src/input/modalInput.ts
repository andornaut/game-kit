export interface ModalInputScope {
  // Only the top open modal accepts input.
  accepts(): boolean;
  // Capture on press/key down and check before completing that same gesture.
  capture(): () => boolean;
  close(): void;
}

export interface ModalScopeOptions {
  // The scope stays on top: one opened while it is open goes directly beneath the lowest pinned
  // scope, as the modal layer places a card under a pinned card.
  readonly pinned?: boolean;
}

export interface ModalInputGate {
  // Input with no modal owner is accepted only when no modal is open.
  accepts(): boolean;
  capture(): () => boolean;
  open(options?: ModalScopeOptions): ModalInputScope;
  // Called immediately and after every stack change, so adapters can clear held controls.
  subscribe(listener: () => void): () => void;
}

// Games apply these guards to scene, page, window and keyboard routes. The gate owns no
// dismissal rules, event listeners or rendering. A gesture never crosses a modal-stack change,
// even if the modal that interrupted it has already closed before its release arrives.
export function createModalInputGate(): ModalInputGate {
  const stack: object[] = [];
  const pins = new Set<object>();
  const listeners = new Set<() => void>();
  let revision = 0;
  const notify = () => {
    revision += 1;
    for (const listener of [...listeners]) {
      listener();
    }
  };
  const capture = (accepts: () => boolean) => {
    const started = revision;
    const accepted = accepts();
    return () => accepted && started === revision && accepts();
  };
  const accepts = () => stack.length === 0;
  return {
    accepts,
    capture: () => capture(accepts),
    open(options = {}) {
      const token = {};
      const lowestPin = options.pinned === true ? -1 : stack.findIndex((open) => pins.has(open));
      if (options.pinned === true) {
        pins.add(token);
      }
      stack.splice(lowestPin < 0 ? stack.length : lowestPin, 0, token);
      notify();
      const accepts = () => stack.at(-1) === token;
      return {
        accepts,
        capture: () => capture(accepts),
        close() {
          const index = stack.indexOf(token);
          if (index >= 0) {
            stack.splice(index, 1);
            pins.delete(token);
            notify();
          }
        },
      };
    },
    subscribe(listener) {
      listeners.add(listener);
      listener();
      return () => listeners.delete(listener);
    },
  };
}
