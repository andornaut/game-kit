// A text line with {name}s that code fills in, and the tables that list the names each line
// may use. A table mirrors its text's shape: a list of names for a line, a nested table for a
// group of lines. A line a table leaves out may use no names.

import { isNonnegativeSafeInteger } from "./json.ts";

export interface FieldTable {
  readonly [key: string]: FieldTable | readonly string[];
}

type FlatFieldTable = Readonly<Record<string, readonly string[]>>;

// The {name}s in a line, in order of appearance.
export function placeholders(line: string): string[] {
  return [...line.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "");
}

// A line's text runs and {name} tokens in order. source is the token as written, braces included.
type LinePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "name"; readonly name: string; readonly source: string };

interface LinePartsOptions {
  // "any" (the default) takes every brace pair around one or more characters other than braces as
  // a name, so a malformed name such as {two words} still reaches the caller to reject. "word"
  // takes only word characters, as placeholders and fillNames do, and leaves any other braces in
  // the text.
  readonly names?: "any" | "word";
}

const NAME_PATTERNS = { any: /\{([^{}]+)\}/g, word: /\{(\w+)\}/g };

// No text part is empty, so adjacent names give consecutive name parts and "" gives none. "{}"
// and a lone brace stay text. Which names are known, and what to do with the rest, is the
// caller's.
export function lineParts(options: LinePartsOptions, line: string): LinePart[] {
  const parts: LinePart[] = [];
  let start = 0;
  for (const match of line.matchAll(NAME_PATTERNS[options.names ?? "any"])) {
    if (match.index > start) {
      parts.push({ kind: "text", text: line.slice(start, match.index) });
    }
    parts.push({ kind: "name", name: match[1] ?? "", source: match[0] });
    start = match.index + match[0].length;
  }
  if (start < line.length) {
    parts.push({ kind: "text", text: line.slice(start) });
  }
  return parts;
}

// Every name, wherever it appears, is replaced by its value; an unknown name is left as is.
export function fillNames(line: string, values: Readonly<Record<string, string>>): string {
  return fillNamesWith((name) => values[name], line);
}

// Resolve each matched name in order. Undefined keeps the original placeholder.
export function fillNamesWith(resolve: (name: string) => string | undefined, line: string): string {
  return line.replace(/\{(\w+)\}/g, (match, name: string) => resolve(name) ?? match);
}

// The line at key in a group, with the names its table lists filled in.
export function fillLine<Table extends FlatFieldTable, K extends keyof Table & string>(
  table: Table,
  lines: Readonly<Record<NoInfer<K>, string>>,
  key: K,
  fields: Readonly<Record<Table[K][number], string>>,
): string {
  return fillNames(lines[key], fields);
}

const MINUS = "−";

// magnitude, the text of amount's size, after amount's sign: a real minus sign or a plus.
export function signedText(amount: number, magnitude: string): string {
  return `${amount < 0 ? MINUS : "+"}${magnitude}`;
}

function assertWholeCount(count: number): void {
  if (!isNonnegativeSafeInteger(count)) {
    throw new RangeError(`Count ${count} is not a whole number from 0 to 2^53 - 1`);
  }
}

// A whole count with en-US thousands separators, "1,234,567", the same as
// Intl.NumberFormat("en-US").format. Throws RangeError on a negative, fractional or unsafe
// count: the caller floors, rounds or clamps it first.
export function groupedCount(count: number): string {
  assertWholeCount(count);
  return String(count).replace(/\B(?=(\d{3})+$)/g, ",");
}

// One unit of a compact count, such as thousands: size counts make one, shown with suffix. A
// count under decimalsBelow of the unit shows one decimal place (none when omitted or 0). A
// count over most whole units moves on to the next unit, and the last unit shows at most most;
// with most omitted the unit never moves on.
interface CompactUnit {
  readonly decimalsBelow?: number;
  readonly most?: number;
  readonly size: number;
  readonly suffix: string;
}

export interface CompactCountOptions {
  // Counts below from show all their digits, ungrouped.
  readonly from: number;
  // How a count becomes whole units or tenths of a unit.
  readonly rounding: "floor" | "round";
  // Whether a decimal count ending in .0 keeps it ("10.0k") or drops it ("1k").
  readonly trailingZero: "drop" | "keep";
  // From the smallest unit up.
  readonly units: readonly CompactUnit[];
}

function assertCompactUnits(units: readonly CompactUnit[]): void {
  if (units.length === 0) {
    throw new RangeError("compactCount needs at least one unit");
  }
  let size = 0;
  for (const { decimalsBelow = 0, most = Number.POSITIVE_INFINITY, suffix, ...unit } of units) {
    if (!(Number.isSafeInteger(unit.size) && unit.size > size)) {
      throw new RangeError(`Unit sizes must be whole and rising, not ${unit.size} after ${size}`);
    }
    if (!(decimalsBelow >= 0 && most > 0)) {
      throw new RangeError(`Unit ${suffix} has decimalsBelow ${decimalsBelow} and most ${most}`);
    }
    size = unit.size;
  }
}

// A count in few characters for a narrow slot: all its digits below options.from, else in the
// first unit whose whole units do not pass its most, with one decimal place below its
// decimalsBelow, as "1.2k", "44.4k", "123M". Throws RangeError as groupedCount does, and on
// units that are not whole and rising or have a negative decimalsBelow or a most that is not
// positive.
export function compactCount(options: CompactCountOptions, count: number): string {
  assertWholeCount(count);
  assertCompactUnits(options.units);
  if (count < options.from) {
    return String(count);
  }
  const round = options.rounding === "floor" ? Math.floor : Math.round;
  for (const [index, unit] of options.units.entries()) {
    const tenths = round((count * 10) / unit.size);
    if (tenths < (unit.decimalsBelow ?? 0) * 10) {
      const decimal = tenths % 10;
      const whole = Math.floor(tenths / 10);
      return decimal === 0 && options.trailingZero === "drop"
        ? `${whole}${unit.suffix}`
        : `${whole}.${decimal}${unit.suffix}`;
    }
    const whole = round(count / unit.size);
    const most = unit.most ?? Number.POSITIVE_INFINITY;
    if (whole <= most || index === options.units.length - 1) {
      return `${Math.min(most, whole)}${unit.suffix}`;
    }
  }
  throw new Error("compactCount found no unit");
}

// Text broken at spaces into lines no wider than maxWidth, as width measures a line. A word
// wider than maxWidth gets a line of its own.
export function wrapWords(
  width: (line: string) => number,
  maxWidth: number,
  text: string,
): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter((part) => part !== "")) {
    const next = line === "" ? word : `${line} ${word}`;
    if (line !== "" && width(next) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  return line === "" ? lines : [...lines, line];
}

// Text split into its sentences, at the spaces after a ".", "!" or "?".
export function sentences(text: string): string[] {
  return text
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => sentence !== "");
}

function isTable(entry: FieldTable | readonly string[] | undefined): entry is FieldTable {
  return entry !== undefined && !Array.isArray(entry);
}

// Each "path: {name}" in text whose line uses a name its table does not list for it.
export function strayNames(table: FieldTable, text: object, path = ""): string[] {
  return Object.entries(text).flatMap(([key, value]: [string, unknown]) => {
    const at = path === "" ? key : `${path}.${key}`;
    const entry = table[key];
    if (typeof value === "string") {
      const allowed: readonly string[] = Array.isArray(entry) ? entry : [];
      return placeholders(value)
        .filter((name) => !allowed.includes(name))
        .map((name) => `${at}: {${name}}`);
    }
    if (typeof value === "object" && value !== null) {
      return strayNames(isTable(entry) ? entry : {}, value, at);
    }
    return [];
  });
}
