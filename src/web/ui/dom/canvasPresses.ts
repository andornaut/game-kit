// The press starts a canvas engine takes from the window for a press outside its canvas, such as
// Phaser's mousedown and touchstart listeners on the window in the bubble phase.
export const CANVAS_PRESS_EVENTS = ["mousedown", "touchstart"] as const;

// Keeps each press that starts on element, page UI over or beside the canvas, from the canvas
// engine's window listeners: stops every CANVAS_PRESS_EVENTS event from bubbling past element. Its
// default stays, so focus, clicks and scrolling are unchanged, and capture-phase listeners, such as
// the Kit's, and pointer events still see the press. Returns the removal.
export function keepPressesFromCanvas(element: EventTarget): () => void {
  const stop = (event: Event) => {
    event.stopPropagation();
  };
  for (const type of CANVAS_PRESS_EVENTS) {
    element.addEventListener(type, stop, { passive: true });
  }
  return () => {
    for (const type of CANVAS_PRESS_EVENTS) {
      element.removeEventListener(type, stop);
    }
  };
}
