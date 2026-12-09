// The event emitter behind the Phaser test stubs: Phaser's EventEmitter members over a listener
// map, built without loading Phaser or Node's events module.
import type { Events } from "phaser";

// The part of Phaser's EventEmitter the stub's emitters implement.
export type StubEmitter = Pick<
  Events.EventEmitter,
  | "addListener"
  | "emit"
  | "eventNames"
  | "listenerCount"
  | "listeners"
  | "off"
  | "on"
  | "once"
  | "removeAllListeners"
  | "removeListener"
>;

type Listener = { context: unknown; fn: (...args: never[]) => unknown; once: boolean };

// Methods are bound fields, so a test may pass one detached. Being a class instance, an emitter
// passed as an override replaces the stub's member instead of merging into it.
class Emitter {
  readonly #listeners = new Map<string | symbol, Listener[]>();

  #add = (event: string | symbol, fn: Listener["fn"], context: unknown, once: boolean) => {
    this.#listeners.set(event, [...(this.#listeners.get(event) ?? []), { context, fn, once }]);
    return this;
  };

  #set(event: string | symbol, listeners: Listener[]) {
    if (listeners.length === 0) {
      this.#listeners.delete(event);
    } else {
      this.#listeners.set(event, listeners);
    }
  }

  addListener = (event: string | symbol, fn: Listener["fn"], context?: unknown) =>
    this.#add(event, fn, context, false);

  emit = (event: string | symbol, ...args: unknown[]) => {
    const current = this.#listeners.get(event) ?? [];
    this.#set(
      event,
      current.filter((listener) => !listener.once),
    );
    for (const { context, fn } of current) {
      (fn as (...args: unknown[]) => unknown).apply(context, args);
    }
    return current.length > 0;
  };

  // The events that have listeners.
  eventNames = () => [...this.#listeners.keys()];

  listenerCount = (event: string | symbol) => this.#listeners.get(event)?.length ?? 0;

  listeners = (event: string | symbol) =>
    (this.#listeners.get(event) ?? []).map(({ fn }) => fn as unknown as () => unknown);

  // As eventemitter3: without fn every listener goes; context and once narrow the match.
  off = (event: string | symbol, fn?: Listener["fn"], context?: unknown, once?: boolean) => {
    this.#set(
      event,
      (this.#listeners.get(event) ?? []).filter(
        (listener) =>
          fn !== undefined &&
          (listener.fn !== fn ||
            (context !== undefined && listener.context !== context) ||
            (once === true && !listener.once)),
      ),
    );
    return this;
  };

  on = this.addListener;

  once = (event: string | symbol, fn: Listener["fn"], context?: unknown) =>
    this.#add(event, fn, context, true);

  removeAllListeners = (event?: string | symbol) => {
    if (event === undefined) {
      this.#listeners.clear();
    } else {
      this.#listeners.delete(event);
    }
    return this;
  };

  removeListener = this.off;
}

export function emitter<Extra extends object>(extra: Extra): StubEmitter & Extra {
  return Object.assign(new Emitter() as unknown as StubEmitter, extra);
}
