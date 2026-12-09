import type { Rect } from "../../../../rect.ts";
import { foregroundDirection } from "../../../../ui/focusKeys.ts";
import {
  checkSliderStep,
  checkSliderSteps,
  sliderGeometry,
  sliderLane,
  type SliderLayout,
  sliderPresentation,
  sliderStepAt,
  sliderStepForKey,
} from "../../../../ui/layout/slider.ts";
import { type FrameTurn, pageToGame } from "../../../../view/index.ts";
import { focusTarget } from "../focusModality.ts";
import { writeLayoutProperties } from "../layoutProperties.ts";
import { REFUSAL_ATTRIBUTES, refuse } from "../refusalCue.ts";
import { readUnit } from "../viewUnits.ts";
import { type ButtonRefusal, refuseButton } from "./button.ts";
import {
  FORM_ROW_CLASS,
  FORM_ROW_ICON_CLASS,
  FORM_ROW_LABEL_CLASS,
  FORM_ROW_NOTE_CLASS,
  FORM_ROW_STATE_CLASS,
  FORM_ROW_TEXT_CLASS,
  FORM_ROW_VALUE_CLASS,
} from "./formRow.ts";
import { rowHooks, type RowPlacement } from "./placedRows.ts";

// The HTML slider row (slider.css with formRow.css): a form row in createFormRows' list, sharing
// its icon, label and value columns, whose first line holds the optional icon (one state-free
// frame of the game's art), the label and optional note, and the value word in the value column,
// placed as the list places a switch's state word. Under that line the lane spans the row's
// content: the game's three-slice track art (--ui-slider-track-image), the fill to the thumb's
// right edge (--ui-slider-fill-image) and the thumb (--ui-slider-thumb-image), each at its
// art-locked size, with disabled and pressed variants. The row is role slider with its step as
// aria-valuenow from 0 to steps and the value word as aria-valuetext; ArrowLeft, ArrowRight, Home
// and End step it, and a press anywhere on the row drags the thumb's centre along the track. A
// touch drags once it travels slop sideways, a tap sets the step where it lifts, and a vertical
// travel is left to the browser's scrolling. A refused slider keeps its focus and value and plays
// its refusal on a press, a drag or a step key: the kit cue, or the game's refuse in its place.
// In a placed list (createFormRows place) the lane, track, fill and thumb are whole CSS px from the
// game's projected edges, the thumb and fill again at every step; with the list's artPixel the
// thumb, the track's height and the caps keep their art size.

export const SLIDER_CLASS = "ui-slider-row";
export const SLIDER_LANE_CLASS = "ui-slider-lane";
export const SLIDER_TRACK_CLASS = "ui-slider-track";
export const SLIDER_EMPTY_CLASS = "ui-slider-empty";
export const SLIDER_FILL_CLASS = "ui-slider-fill";
export const SLIDER_THUMB_CLASS = "ui-slider-thumb";

export interface SliderState {
  // The current step, a whole number from 0 to steps.
  readonly step: number;
  // Player text: the value word, such as 50% or Muted, shown and read as the value.
  readonly value: string;
  // A refused slider keeps its value; presses, drags and step keys play its refusal.
  readonly refused?: boolean;
}

// How a refused slider refuses: with cue the kit cue, restarted on each refusal; with refuse the
// game's refuse(reducedMotion, control) in its place, with reducedMotion() read at that refusal and
// the slider row, the game owning its replay and stopping.
export type SliderRefusal = ButtonRefusal<HTMLElement>;

export interface SliderOptions {
  // Player text: the row's name, and its note, read as its description.
  readonly label: string;
  readonly note?: string;
  // The game's decorative icon art, one state-free frame.
  readonly icon?: Element;
  readonly steps: number;
  readonly layout: SliderLayout;
  // Read on each refresh and before each change.
  readonly getState: () => SliderState;
  // Sets the step; the slider refreshes after it.
  readonly change: (step: number) => void;
  // Told the step after a key changes it and when a drag or tap ends uncancelled.
  readonly commit?: (step: number) => void;
  // Base px a touch travels before it drags sideways or is left to scroll.
  readonly slop: number;
  // Clockwise page turn in client space. Defaults to zero. A turn change cancels an active press.
  readonly frameTurn?: () => FrameTurn;
  // A caller guard, such as readiness or a modal scope: false ignores presses and keys and ends a
  // drag.
  readonly active?: () => boolean;
  // Plays on a refused slider's press, drag or step key.
  readonly refusal?: SliderRefusal;
  readonly className?: string;
}

export interface SliderView {
  readonly element: HTMLElement;
  readonly label: HTMLElement;
  readonly note: HTMLElement;
  // The value word.
  readonly value: HTMLElement;
  readonly track: HTMLElement;
  readonly thumb: HTMLElement;
  setLabel(label: string): void;
  setNote(note: string | undefined): void;
  // Applies layout. Throws, before any change, on an invalid layout.
  setLayout(layout: SliderLayout): void;
  // Reads the state and updates the value, the thumb and the row's state.
  refresh(): void;
  dispose(): void;
}

let sliders = 0;

function span(document: Document, className: string): HTMLElement {
  const element = document.createElement("span");
  element.className = className;
  return element;
}

interface Press {
  readonly id: number;
  readonly start: { readonly x: number; readonly y: number };
  readonly turn: FrameTurn;
  // A touch is pending until it travels slop or lifts; vertical is left to scroll.
  mode: "pending" | "sliding" | "vertical" | "refused";
}

// The slider's key: A and H (Left), and D and L (Right) at their physical positions step as the
// arrows do. Up and down keys stay with focus navigation.
function sliderKey(event: KeyboardEvent): string {
  const direction = foregroundDirection(event.code);
  return direction === "left" ? "ArrowLeft" : direction === "right" ? "ArrowRight" : event.key;
}

export function createSlider(document: Document, options: SliderOptions): SliderView {
  const { className, icon, steps } = options;
  checkSliderSteps(steps);
  if (!Number.isFinite(options.slop) || options.slop < 0) {
    throw new RangeError("slop must be finite and nonnegative");
  }
  sliders += 1;
  const id = `ui-slider-${sliders}`;
  const element = document.createElement("div");
  element.className = `${className ?? ""} ${FORM_ROW_CLASS} ${SLIDER_CLASS}`.trim();
  element.tabIndex = 0;
  element.setAttribute("role", "slider");
  element.setAttribute("aria-orientation", "horizontal");
  element.setAttribute("aria-valuemin", "0");
  element.setAttribute("aria-valuemax", String(steps));
  writeLayoutProperties({ "--ui-slider-steps": steps }, element);

  const iconCell = icon === undefined ? undefined : span(document, FORM_ROW_ICON_CLASS);
  if (icon !== undefined) {
    icon.setAttribute("aria-hidden", "true");
    iconCell!.append(icon);
  }
  const text = span(document, FORM_ROW_TEXT_CLASS);
  const label = span(document, FORM_ROW_LABEL_CLASS);
  label.id = `${id}-label`;
  label.setAttribute(REFUSAL_ATTRIBUTES.label, "");
  element.setAttribute("aria-labelledby", label.id);
  const note = span(document, FORM_ROW_NOTE_CLASS);
  note.id = `${id}-note`;
  note.setAttribute("aria-hidden", "true");
  text.append(label, note);
  const valueCell = span(document, FORM_ROW_VALUE_CLASS);
  const value = span(document, FORM_ROW_STATE_CLASS);
  value.setAttribute("aria-hidden", "true");
  value.setAttribute(REFUSAL_ATTRIBUTES.label, "");
  valueCell.append(value);
  const lane = span(document, SLIDER_LANE_CLASS);
  lane.setAttribute("aria-hidden", "true");
  const track = span(document, SLIDER_TRACK_CLASS);
  const thumb = span(document, SLIDER_THUMB_CLASS);
  track.append(span(document, SLIDER_EMPTY_CLASS), span(document, SLIDER_FILL_CLASS), thumb);
  lane.append(track);
  element.append(...(iconCell === undefined ? [] : [iconCell]), text, valueCell, lane);

  let layout = options.layout;
  let written: readonly string[] = [];
  let placement: RowPlacement | undefined;
  // The lane's parts at step in CSS px between the projected edges, each from its holder's corner:
  // the track from the lane's, the thumb from the track's. The caps' border widths are projected
  // apart from their slices, which stay in art pixels, or with artPixel are their art width.
  const writeLane = (placed: NonNullable<RowPlacement["lane"]>, step: number) => {
    const { artPixel } = placed;
    const context = {
      art: layout.art,
      origin: { x: placed.units.x, y: placed.units.y },
      steps,
      width: placed.units.width,
    };
    const units = sliderGeometry(context, step);
    const at = sliderGeometry(
      { ...context, ...(artPixel === undefined ? {} : { artPixel }), project: placed.project },
      step,
    );
    const { caps } = layout.art.track;
    const right = (rect: Rect) => rect.x + rect.width;
    const x = (edge: number) => placed.project.x(edge);
    const capLeft =
      artPixel === undefined ? x(units.track.x + caps.left) - at.track.x : caps.left * artPixel;
    const capRight = (bar: Rect, drawn: Rect) =>
      artPixel === undefined ? right(drawn) - x(right(bar) - caps.right) : caps.right * artPixel;
    writeLayoutProperties(
      {
        "--ui-slider-empty-cap-left": capLeft,
        "--ui-slider-empty-cap-right": capRight(units.track, at.track),
        "--ui-slider-fill-cap-left": capLeft,
        "--ui-slider-fill-cap-right": capRight(units.fill, at.fill),
        "--ui-slider-fill-width": at.fill.width,
        "--ui-slider-lane-height": at.lane.height,
        "--ui-slider-thumb-height": at.thumb.height,
        "--ui-slider-thumb-left": at.thumb.x - at.track.x,
        "--ui-slider-thumb-top": at.thumb.y - at.track.y,
        "--ui-slider-thumb-width": at.thumb.width,
        "--ui-slider-track-height": at.track.height,
        "--ui-slider-track-top": at.track.y - at.lane.y,
      },
      element,
    );
  };
  const writePlacement = (placed: RowPlacement, step: number) => {
    writeLayoutProperties(placed.properties, element);
    if (placed.lane !== undefined) {
      writeLane(placed.lane, step);
    }
  };
  rowHooks.set(element, {
    entry() {
      if (layout.line === undefined) {
        throw new RangeError("A placed slider row needs its layout's line");
      }
      return {
        ...(layout.height === undefined ? {} : { height: layout.height }),
        lane: {
          ...(layout.gap === undefined ? {} : { gap: layout.gap }),
          height: sliderLane(layout.art).height,
          ...(layout.inset === undefined ? {} : { inset: layout.inset }),
          line: layout.line,
        },
      };
    },
    place(placed) {
      const step = state().step;
      if (placed.lane !== undefined) {
        const { project, units } = placed.lane;
        sliderGeometry(
          {
            art: layout.art,
            ...(placed.lane.artPixel === undefined ? {} : { artPixel: placed.lane.artPixel }),
            origin: units,
            project,
            steps,
            width: units.width,
          },
          step,
        );
      }
      return () => {
        placement = placed;
        writePlacement(placed, step);
      };
    },
  });
  const setLayout = (next: SliderLayout) => {
    const properties = sliderPresentation(next);
    for (const name of written) {
      if (!Object.hasOwn(properties, name)) {
        element.style.removeProperty(name);
      }
    }
    writeLayoutProperties(properties, element);
    written = Object.keys(properties);
    layout = next;
    if (placement !== undefined) {
      writePlacement(placement, state().step);
    }
  };
  setLayout(layout);

  const setLabel = (next: string) => {
    if (next.trim() === "") {
      throw new RangeError("A slider requires a nonempty label");
    }
    label.textContent = next;
  };
  setLabel(options.label);
  const setNote = (next: string | undefined) => {
    const shown = next !== undefined && next !== "";
    note.textContent = shown ? next : "";
    note.hidden = !shown;
    if (shown) {
      element.setAttribute("aria-describedby", note.id);
    } else {
      element.removeAttribute("aria-describedby");
    }
  };
  setNote(options.note);

  let disposed = false;
  const state = () => {
    const current = options.getState();
    checkSliderStep(steps, current.step);
    return current;
  };
  const refresh = () => {
    const { refused, step, value: word } = state();
    element.setAttribute("aria-valuenow", String(step));
    element.setAttribute("aria-valuetext", word);
    if (refused === true) {
      element.setAttribute("aria-disabled", "true");
    } else {
      element.removeAttribute("aria-disabled");
    }
    if (value.textContent !== word) {
      value.textContent = word;
    }
    writeLayoutProperties({ "--ui-slider-step": step }, element);
    if (placement?.lane !== undefined) {
      writeLane(placement.lane, step);
    }
  };
  refresh();

  const admitted = () =>
    !disposed &&
    element.isConnected &&
    element.closest("[inert], [hidden]") === null &&
    options.active?.() !== false;
  const playRefusal = () => {
    const { refusal } = options;
    if (refusal === undefined) {
      return;
    }
    // The kit cue restarts on each refusal here, unlike refuseButton's.
    if (refusal.refuse !== undefined) {
      refuseButton(refusal, element);
    } else {
      refuse(refusal.cue, refusal.reducedMotion(), element);
    }
  };
  // Sets the step unless refused, and returns whether the slider took it.
  const apply = (step: number): boolean => {
    const current = state();
    if (current.refused === true) {
      playRefusal();
      return false;
    }
    if (step !== current.step) {
      options.change(step);
      refresh();
    }
    return true;
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey || !admitted()) {
      return;
    }
    const before = state().step;
    const next = sliderStepForKey(steps, before, sliderKey(event));
    if (next === undefined) {
      return;
    }
    event.preventDefault();
    if (apply(next) && state().step !== before) {
      options.commit?.(state().step);
    }
  };

  const frameTurn = () => options.frameTurn?.() ?? 0;
  // Measure along the track's local horizontal axis even when the page turns.
  const trackSpan = (turn: FrameTurn) => {
    const box = track.getBoundingClientRect();
    const length = turn === 0 ? box.width : box.height;
    const units = placement?.lane?.units.width;
    const unit = units !== undefined && length > 0 ? length / units : readUnit(element);
    return { box, length, unit };
  };
  const stepAt = (turn: FrameTurn, event: PointerEvent) => {
    const { box, length, unit } = trackSpan(turn);
    const width = Math.max(layout.art.thumb.width, Math.round(length / unit));
    const client = { x: event.clientX, y: event.clientY };
    const along =
      turn === 0 || length === 0
        ? client.x - box.left
        : pageToGame(turn, box, { height: box.width, width: length }, client).x;
    return sliderStepAt({ art: layout.art, steps, width }, along / unit);
  };
  let press: Press | undefined;
  const listening = { capture: true } as const;
  const end = (cancelled: boolean) => {
    const ended = press;
    press = undefined;
    element.removeAttribute("data-ui-pressed");
    document.removeEventListener("pointermove", onMove, listening);
    document.removeEventListener("pointerup", onUp, listening);
    document.removeEventListener("pointercancel", onUp, listening);
    if (!cancelled && ended?.mode === "sliding") {
      options.commit?.(state().step);
    }
  };
  // Starts sliding, focused as a press focuses, without a keyboard ring.
  const slide = (current: Press, event: PointerEvent) => {
    current.mode = "sliding";
    focusTarget(element);
    if (apply(stepAt(current.turn, event))) {
      element.setAttribute("data-ui-pressed", "");
    } else {
      current.mode = "refused";
    }
  };
  function onMove(event: PointerEvent) {
    const current = press;
    if (current === undefined || event.pointerId !== current.id) {
      return;
    }
    if (!admitted() || current.turn !== frameTurn()) {
      end(true);
      return;
    }
    if (current.mode === "pending") {
      const { unit } = trackSpan(current.turn);
      const dx = Math.abs(event.clientX - current.start.x);
      const dy = Math.abs(event.clientY - current.start.y);
      const along = current.turn === 0 ? dx : dy;
      const across = current.turn === 0 ? dy : dx;
      if (Math.max(dx, dy) > options.slop * unit) {
        if (across >= along) {
          current.mode = "vertical";
        } else {
          slide(current, event);
        }
      }
    } else if (current.mode === "sliding" && !apply(stepAt(current.turn, event))) {
      current.mode = "refused";
    }
  }
  function onUp(event: PointerEvent) {
    const current = press;
    if (current === undefined || event.pointerId !== current.id) {
      return;
    }
    const cancelled = event.type === "pointercancel" || !admitted() || current.turn !== frameTurn();
    if (!cancelled && current.mode === "pending") {
      slide(current, event);
    } else if (!cancelled && current.mode === "sliding") {
      apply(stepAt(current.turn, event));
    }
    end(cancelled);
  }
  const onDown = (event: PointerEvent) => {
    if (press !== undefined || event.button !== 0 || !admitted()) {
      return;
    }
    const current: Press = {
      id: event.pointerId,
      mode: "pending",
      start: { x: event.clientX, y: event.clientY },
      turn: frameTurn(),
    };
    press = current;
    document.addEventListener("pointermove", onMove, listening);
    document.addEventListener("pointerup", onUp, listening);
    document.addEventListener("pointercancel", onUp, listening);
    if (event.pointerType !== "touch") {
      // No text selection or native drag.
      event.preventDefault();
      slide(current, event);
    }
  };
  element.addEventListener("pointerdown", onDown);
  element.addEventListener("keydown", onKey);

  return {
    dispose() {
      if (disposed) {
        return;
      }
      end(true);
      disposed = true;
      element.removeEventListener("pointerdown", onDown);
      element.removeEventListener("keydown", onKey);
    },
    element,
    label,
    note,
    refresh() {
      if (!disposed) {
        refresh();
      }
    },
    setLabel,
    setLayout,
    setNote,
    thumb,
    track,
    value,
  };
}
