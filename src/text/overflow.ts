// How text set on lines lines, its widest line widest screen pixels, misses most lines no
// wider than room, such as "4 lines of 3, 530px wide in 488px"; "" where it fits.
export function overflowOf(most: number, room: number, lines: number, widest: number): string {
  return [
    lines > most ? `${lines} lines of ${most}` : "",
    widest > room ? `${widest}px wide in ${room}px` : "",
  ]
    .filter((part) => part !== "")
    .join(", ");
}
