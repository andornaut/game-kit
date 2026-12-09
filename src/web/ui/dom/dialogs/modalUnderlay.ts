import type { ModalInputGate } from "../../../../input/index.ts";
import { MODAL_RASTER_DIM } from "../../../../view/index.ts";

// The raster modal dim for native layers: a covered root keeps its paint, visibly dimmed by a CSS
// brightness(MODAL_RASTER_DIM.brightness) appended to its own inline filter, and with
// followModalUnderlay turns inert and aria-hidden, so the background under a modal stays painted,
// dimmed and inactive. A root inside another dimmed root is not dimmed again, so nested roots
// darken once. Removing the dim restores the inline filter the root had, unless something else
// changed the filter meanwhile, which then stays.

interface DimState {
  readonly owners: Set<object>;
  filter: string;
  priority: string;
  applied?: string;
}

const states = new WeakMap<HTMLElement, DimState>();
const roots = new Set<HTMLElement>();

function restore(root: HTMLElement, state: DimState): void {
  if (state.applied === undefined) {
    return;
  }
  if (root.style.filter === state.applied) {
    root.style.setProperty("filter", state.filter, state.priority);
  } else {
    state.filter = root.style.filter;
    state.priority = root.style.getPropertyPriority("filter");
  }
  delete state.applied;
}

function refreshRoots(): void {
  const current: { readonly root: HTMLElement; readonly state: DimState }[] = [];
  for (const root of roots) {
    const state = states.get(root)!;
    restore(root, state);
    current.push({ root, state });
  }
  for (const { root, state } of current) {
    if (
      state.owners.size === 0 ||
      current.some(
        (other) => other.root !== root && other.state.owners.size > 0 && other.root.contains(root),
      )
    ) {
      continue;
    }
    state.filter = root.style.filter;
    state.priority = root.style.getPropertyPriority("filter");
    const original = state.filter && state.filter !== "none" ? `${state.filter} ` : "";
    state.applied = `${original}brightness(${MODAL_RASTER_DIM.brightness})`;
    root.style.setProperty("filter", state.applied, state.priority);
  }
}

// One owner's dim request on root: each owner dims it independently, and it stays dimmed while
// any owner does.
function dimRequest(root: HTMLElement): (covered: boolean) => void {
  let state = states.get(root);
  if (state === undefined) {
    state = { filter: "", owners: new Set(), priority: "" };
    states.set(root, state);
  }
  const owned = state;
  const owner = {};
  return (covered) => {
    if (covered) {
      owned.owners.add(owner);
      roots.add(root);
    } else {
      owned.owners.delete(owner);
      if (owned.owners.size === 0) {
        restore(root, owned);
        roots.delete(root);
      }
    }
    refreshRoots();
  };
}

const explicit = new WeakMap<HTMLElement, (covered: boolean) => void>();

// Dims or undims root for the caller, such as a panel the game hides behind another of its own.
// Repeated calls for one root share one request.
export function setModalDimmed(root: HTMLElement, dimmed: boolean): void {
  let request = explicit.get(root);
  if (request === undefined) {
    request = dimRequest(root);
    explicit.set(root, request);
  }
  request(dimmed);
}

// Reapplies the dim over element when a dimmed root holds it, after the game rewrote the root's
// inline filter or replaced what it paints.
export function refreshModalDim(element: HTMLElement): void {
  if ([...roots].some((root) => root.contains(element))) {
    refreshRoots();
  }
}

interface UnderlayState {
  leases: number;
  readonly owners: Set<object>;
  // What covering changed, so uncovering restores only that: another owner of the root, such as
  // its own modal lifecycle, may change inertness or aria-hidden while it is covered.
  covered?: { readonly hidden: string | null | undefined; readonly inert: boolean };
}

const underlays = new WeakMap<HTMLElement, UnderlayState>();

function cover(element: HTMLElement, state: UnderlayState): void {
  if (state.covered !== undefined) {
    return;
  }
  const hidden = element.getAttribute("aria-hidden");
  state.covered = { hidden: hidden === "true" ? undefined : hidden, inert: !element.inert };
  element.inert = true;
  element.setAttribute("aria-hidden", "true");
}

function uncover(element: HTMLElement, state: UnderlayState): void {
  const changed = state.covered;
  if (changed === undefined) {
    return;
  }
  delete state.covered;
  if (changed.inert) {
    element.inert = false;
  }
  if (changed.hidden === null) {
    element.removeAttribute("aria-hidden");
  } else if (changed.hidden !== undefined) {
    element.setAttribute("aria-hidden", changed.hidden);
  }
}

export interface ModalUnderlay {
  // Stops following: undims and uncovers what this call covered.
  (): void;
  // Rereads gate.accepts() now.
  refresh(): void;
}

// Keeps element, a native root under the game's modals (such as a HUD or top bar, not the modal
// itself), dimmed, inert and aria-hidden while gate refuses input with no modal owner, that is
// while a modal is open, and restores what covering changed when the last one closes. Several
// calls on one root are counted, and a root covered by any stays covered.
export function followModalUnderlay(
  gate: Pick<ModalInputGate, "accepts" | "subscribe">,
  element: HTMLElement,
): ModalUnderlay {
  const request = dimRequest(element);
  const owner = {};
  let state = underlays.get(element);
  if (state === undefined) {
    state = { leases: 0, owners: new Set() };
    underlays.set(element, state);
  }
  const leased = state;
  leased.leases++;
  let alive = true;
  const refresh = () => {
    if (!alive) {
      return;
    }
    const covered = !gate.accepts();
    request(covered);
    if (covered) {
      leased.owners.add(owner);
    } else {
      leased.owners.delete(owner);
    }
    if (leased.owners.size > 0) {
      cover(element, leased);
    } else {
      uncover(element, leased);
    }
  };
  const stop = gate.subscribe(refresh);
  refresh();
  return Object.assign(
    () => {
      if (!alive) {
        return;
      }
      leased.owners.delete(owner);
      request(false);
      if (leased.owners.size === 0) {
        uncover(element, leased);
      }
      alive = false;
      leased.leases--;
      if (leased.leases === 0) {
        underlays.delete(element);
      }
      stop();
    },
    { refresh },
  );
}
