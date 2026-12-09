// A text line with {name}s that code fills in, and the tables that list the names each line
// may use. A table mirrors its text's shape: a list of names for a line, a nested table for a
// group of lines. A line a table leaves out may use no names.

export interface FieldTable {
  readonly [key: string]: FieldTable | readonly string[];
}

type FlatFieldTable = Readonly<Record<string, readonly string[]>>;

// The {name}s in a line, in order of appearance.
export function placeholders(line: string): string[] {
  return [...line.matchAll(/\{(\w+)\}/g)].map((match) => match[1] ?? "");
}

// A line's text runs and {name} tokens in order. source is the token as written, braces included.
export type LinePart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "name"; readonly name: string; readonly source: string };

export interface LinePartsOptions {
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
