import { ObsoleteUpdateOfferError, type UpdateOffer } from "../../index.ts";

// The prompt's state. visible: an offer is held. accepting: Update now is saving and switching.
// acceptFailed: the last Update now failed and the offer stays for a retry ("retry" failure).
export interface UpdateOfferSnapshot {
  readonly acceptFailed: boolean;
  readonly accepting: boolean;
  readonly version: string | undefined;
  readonly visible: boolean;
}

export interface UpdateOfferOptions {
  // A failure other than an obsolete offer. "hide" (default) closes the prompt if its offer is
  // still current. "retry" keeps the current offer and sets acceptFailed.
  readonly failure?: "hide" | "retry";
  // A new offer while Update now is accepting. "replace" (default) holds it, clearing
  // acceptFailed. "drop" ignores it.
  readonly offerWhileAccepting?: "drop" | "replace";
  // Called for a failure other than an obsolete offer. Defaults to console.warn.
  readonly onAcceptFailure?: (error: unknown) => void;
  // A resolved Update now. "keep" (default) changes nothing until the next document replaces
  // this one. "hide" ends accepting and closes the prompt if its offer is still current.
  readonly success?: "hide" | "keep";
}

type Listener = (snapshot: UpdateOfferSnapshot) => void;

export interface UpdateOfferState {
  // Update now: passes save to updateNow. Ignored with no offer or while accepting.
  accept(save: () => void | PromiseLike<void>): void;
  current(): UpdateOfferSnapshot;
  // Calls offer.dismiss() and closes the prompt. Ignored with no offer or while accepting.
  dismiss(): void;
  // Ends notification. Later calls and settlements change nothing.
  dispose(): void;
  // The launch's onUpdateReady.
  offer(offer: UpdateOffer): void;
  subscribe(listener: Listener): () => void;
}

function notify(listener: Listener, snapshot: UpdateOfferSnapshot): void {
  try {
    listener(snapshot);
  } catch (error) {
    console.error("Update offer state callback failed.", error);
  }
}

const HIDDEN: UpdateOfferSnapshot = {
  acceptFailed: false,
  accepting: false,
  version: undefined,
  visible: false,
};

function warnFailure(error: unknown): void {
  console.warn("Update now could not switch builds.", error);
}

// Holds the launch's current UpdateOffer for a page-owned prompt. Each change publishes one
// snapshot, which a late subscriber receives synchronously.
export function createUpdateOfferState(options: UpdateOfferOptions = {}): UpdateOfferState {
  const failure = options.failure ?? "hide";
  const offerWhileAccepting = options.offerWhileAccepting ?? "replace";
  const onAcceptFailure = options.onAcceptFailure ?? warnFailure;
  const success = options.success ?? "keep";
  const listeners = new Set<Listener>();
  let held: UpdateOffer | undefined;
  let accepting = false;
  let acceptFailed = false;
  let disposed = false;
  let snapshot = HIDDEN;

  const publish = () => {
    if (disposed) {
      return;
    }
    const next: UpdateOfferSnapshot = {
      acceptFailed,
      accepting,
      version: held?.version,
      visible: held !== undefined,
    };
    if (
      next.acceptFailed === snapshot.acceptFailed &&
      next.accepting === snapshot.accepting &&
      next.version === snapshot.version &&
      next.visible === snapshot.visible
    ) {
      return;
    }
    snapshot = next;
    for (const listener of [...listeners]) {
      if (snapshot !== next) {
        break;
      }
      if (listeners.has(listener)) {
        notify(listener, next);
      }
    }
  };

  const hide = () => {
    held = undefined;
    accepting = false;
    acceptFailed = false;
  };

  const settle = (accepted: UpdateOffer, error: unknown) => {
    if (disposed) {
      return;
    }
    accepting = false;
    if (error instanceof ObsoleteUpdateOfferError) {
      // The launch can share a pending switch with an offer for a different version.
      if (error.version === accepted.version && held === accepted) {
        hide();
      }
      publish();
      return;
    }
    if (failure === "retry") {
      acceptFailed = held !== undefined;
    } else if (held === accepted) {
      hide();
    }
    publish();
    try {
      onAcceptFailure(error);
    } catch (reportError) {
      console.error("Update offer failure callback failed.", reportError);
    }
  };

  return {
    accept(save) {
      const accepted = held;
      if (disposed || accepted === undefined || accepting) {
        return;
      }
      accepting = true;
      acceptFailed = false;
      publish();
      if (disposed) {
        return;
      }
      if (held !== accepted) {
        // A listener replaced the offer before the switch started.
        accepting = false;
        publish();
        return;
      }
      let switching: Promise<void>;
      try {
        switching = accepted.updateNow(save);
      } catch (error) {
        settle(accepted, error);
        return;
      }
      void switching.then(
        () => {
          if (disposed || success === "keep") {
            return;
          }
          accepting = false;
          if (held === accepted) {
            hide();
          }
          publish();
        },
        (error: unknown) => settle(accepted, error),
      );
    },
    current: () => snapshot,
    dismiss() {
      const dismissed = held;
      if (disposed || dismissed === undefined || accepting) {
        return;
      }
      hide();
      dismissed.dismiss();
      publish();
    },
    dispose() {
      disposed = true;
      held = undefined;
      snapshot = HIDDEN;
      listeners.clear();
    },
    offer(next) {
      if (disposed || (accepting && offerWhileAccepting === "drop")) {
        return;
      }
      held = next;
      acceptFailed = false;
      publish();
    },
    subscribe(listener) {
      if (disposed) {
        return () => {};
      }
      listeners.add(listener);
      notify(listener, snapshot);
      return () => listeners.delete(listener);
    },
  };
}
