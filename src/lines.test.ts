import { describe, expect, it } from "vitest";

import {
  compactCount,
  type CompactCountOptions,
  type FieldTable,
  fillLine,
  fillNamesWith,
  groupedCount,
  lineParts,
  placeholders,
  sentences,
  strayNames,
  wrapWords,
} from "./lines.ts";

describe("lineParts", () => {
  it("splits text runs and names in order with each token's source", () => {
    expect(lineParts({}, "Press {jump} to {use} it.")).toEqual([
      { kind: "text", text: "Press " },
      { kind: "name", name: "jump", source: "{jump}" },
      { kind: "text", text: " to " },
      { kind: "name", name: "use", source: "{use}" },
      { kind: "text", text: " it." },
    ]);
  });

  it("omits empty text runs and keeps adjacent names apart", () => {
    expect(lineParts({}, "")).toEqual([]);
    expect(lineParts({}, "{a}{b}")).toEqual([
      { kind: "name", name: "a", source: "{a}" },
      { kind: "name", name: "b", source: "{b}" },
    ]);
  });

  it("leaves {} and lone braces as text", () => {
    expect(lineParts({}, "{} and a lone { brace")).toEqual([
      { kind: "text", text: "{} and a lone { brace" },
    ]);
    expect(lineParts({}, "{{a}}")).toEqual([
      { kind: "text", text: "{" },
      { kind: "name", name: "a", source: "{a}" },
      { kind: "text", text: "}" },
    ]);
  });

  // A caller that rejects unknown names must be handed a malformed one.
  it("takes any brace token by default so malformed names stay detectable", () => {
    expect(lineParts({ names: "any" }, "Go {Two Words}!")).toEqual([
      { kind: "text", text: "Go " },
      { kind: "name", name: "Two Words", source: "{Two Words}" },
      { kind: "text", text: "!" },
    ]);
    expect(lineParts({}, "Go {Two Words}!")).toEqual(
      lineParts({ names: "any" }, "Go {Two Words}!"),
    );
  });

  // Only the placeholders pattern counts as a name, so other braces stay text.
  it("takes only word names with names: word, as placeholders does", () => {
    const line = "{owner} met {Two Words} at {place}";
    expect(lineParts({ names: "word" }, line)).toEqual([
      { kind: "name", name: "owner", source: "{owner}" },
      { kind: "text", text: " met {Two Words} at " },
      { kind: "name", name: "place", source: "{place}" },
    ]);
    expect(
      lineParts({ names: "word" }, line).flatMap((part) =>
        part.kind === "name" ? [part.name] : [],
      ),
    ).toEqual(placeholders(line));
  });
});

describe("fillNamesWith", () => {
  it("resolves each occurrence lazily, keeps missing tokens and inserts literal replacement text", () => {
    const names: string[] = [];
    let uses = 0;
    const result = fillNamesWith((name) => {
      names.push(name);
      return name === "count" ? String(++uses) : name === "literal" ? "$&{count}" : undefined;
    }, "{count} {unknown} {count} {literal}");
    expect(result).toBe("1 {unknown} 2 $&{count}");
    expect(names).toEqual(["count", "unknown", "count", "literal"]);
  });
});

describe("strayNames", () => {
  it("reports each name a line uses that its table does not list", () => {
    for (const [, table, text, stray] of [
      ["a listed name", { a: ["dog"] }, { a: "{dog}!" }, []],
      ["an unlisted name", { a: ["dog"] }, { a: "{dog} {gear}" }, ["a: {gear}"]],
      ["a line its table leaves out", {}, { a: "{dog}" }, ["a: {dog}"]],
      [
        "a line in a group",
        { g: { a: [] } },
        { g: { a: "{x}", b: "{y}" } },
        ["g.a: {x}", "g.b: {y}"],
      ],
    ] satisfies readonly [string, FieldTable, object, string[]][]) {
      expect(strayNames(table, text)).toEqual(stray);
    }
  });
});

describe("fillLine", () => {
  it("fills every name, wherever it appears", () => {
    const table = { line: ["owner"] } as const;
    expect(fillLine(table, { line: "{owner}, {owner}!" }, "line", { owner: "Rosa" })).toBe(
      "Rosa, Rosa!",
    );
  });
});

describe("sentences", () => {
  it.each<[string, string, string[]]>([
    [
      "splits at each sentence's end",
      "Ends here. Then this! Why?",
      ["Ends here.", "Then this!", "Why?"],
    ],
    ["keeps one sentence whole", "One sentence, no break", ["One sentence, no break"]],
    ["keeps a mark inside a word", "Cash is $1.50 now.", ["Cash is $1.50 now."]],
    ["gives empty text no sentences", " ", []],
  ])("%s", (_name, text, expected) => {
    expect(sentences(text)).toEqual(expected);
  });
});

describe("wrapWords", () => {
  const chars = (line: string) => line.length;

  it("breaks between words within the width, a long word on its own line", () => {
    for (const [, width, text, expected] of [
      [
        "breaks between words, keeping each line within the width",
        12,
        "He already did 10K. He's fine.",
        ["He already", "did 10K.", "He's fine."],
      ],
      [
        "gives a word longer than the width a line of its own",
        4,
        "a supercalifragilistic b",
        ["a", "supercalifragilistic", "b"],
      ],
      ["keeps text within the width on one line", Infinity, "one  two\nthree", ["one two three"]],
    ] satisfies readonly [string, number, string, string[]][]) {
      expect(wrapWords(chars, width, text)).toEqual(expected);
    }
  });
});

describe("groupedCount", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1000, "1,000"],
    [1_234_567, "1,234,567"],
    [Number.MAX_SAFE_INTEGER, "9,007,199,254,740,991"],
  ])("groups %i as %s, as en-US does", (count, text) => {
    expect(groupedCount(count)).toBe(text);
    expect(groupedCount(count)).toBe(new Intl.NumberFormat("en-US").format(count));
  });

  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("refuses %s", (count) => {
    expect(() => groupedCount(count)).toThrow(RangeError);
  });
});

// A pill count: whole below 10,000, thousands to a rounded tenth below 100k, rounded whole
// thousands to 9999k, then rounded millions to at most 9999m.
const PILL: CompactCountOptions = {
  from: 10_000,
  rounding: "round",
  trailingZero: "keep",
  units: [
    { decimalsBelow: 100, most: 9999, size: 1000, suffix: "k" },
    { most: 9999, size: 1_000_000, suffix: "m" },
  ],
};

// Short dollars: at most three digits, rounded down, one decimal under ten of a unit.
const SHORT_DOLLARS: CompactCountOptions = {
  from: 1000,
  rounding: "floor",
  trailingZero: "drop",
  units: [
    { decimalsBelow: 10, most: 999, size: 1000, suffix: "k" },
    { decimalsBelow: 10, most: 999, size: 1e6, suffix: "M" },
    { decimalsBelow: 10, most: 999, size: 1e9, suffix: "B" },
    { decimalsBelow: 10, size: 1e12, suffix: "T" },
  ],
};

// Each form written by hand, as oracles for the sweep below.
function pillCount(whole: number): string {
  if (whole < 10_000) {
    return String(whole);
  }
  const tenths = Math.round(whole / 100);
  if (tenths < 1000) {
    return `${Math.floor(tenths / 10)}.${tenths % 10}k`;
  }
  const thousands = Math.round(whole / 1000);
  if (thousands < 10_000) {
    return `${thousands}k`;
  }
  return `${Math.min(9999, Math.round(whole / 1_000_000))}m`;
}

function shortDollars(dollars: number): string {
  const units = ["k", "M", "B", "T"];
  const place = units.filter((_, i) => dollars >= 1000 ** (i + 1)).length - 1;
  const unit = units[place];
  if (unit === undefined) {
    return String(dollars);
  }
  const tenths = Math.floor(dollars / (1000 ** (place + 1) / 10));
  return tenths < 100 ? `${tenths / 10}${unit}` : `${Math.floor(tenths / 10)}${unit}`;
}

describe("compactCount", () => {
  it.each([
    [9999, "9999"],
    [10_000, "10.0k"],
    [44_449, "44.4k"],
    [99_949, "99.9k"],
    [99_950, "100k"],
    [9_999_499, "9999k"],
    [9_999_500, "10m"],
    [20_000_000_000, "9999m"],
  ])("writes the rounded pill count %i as %s", (count, text) => {
    expect(compactCount(PILL, count)).toBe(text);
  });

  it.each([
    [999, "999"],
    [1000, "1k"],
    [1299, "1.2k"],
    [12_999, "12k"],
    [999_999, "999k"],
    [1_000_000, "1M"],
    [123_456_789, "123M"],
    [1_200_000_000, "1.2B"],
    [1_234_000_000_000_000, "1234T"],
  ])("writes the floored short dollars %i as %s", (count, text) => {
    expect(compactCount(SHORT_DOLLARS, count)).toBe(text);
  });

  it("matches a hand-written form of each across its range", () => {
    for (let count = 0; count < 3e10; count = Math.floor(count * 1.013) + 7) {
      expect(compactCount(PILL, count)).toBe(pillCount(count));
      expect(compactCount(SHORT_DOLLARS, count)).toBe(shortDollars(count));
    }
  });

  it.each<[string, CompactCountOptions]>([
    ["no units", { ...PILL, units: [] }],
    [
      "falling units",
      {
        ...PILL,
        units: [
          { size: 1000, suffix: "k" },
          { size: 10, suffix: "d" },
        ],
      },
    ],
    ["a fractional unit", { ...PILL, units: [{ size: 0.5, suffix: "h" }] }],
    [
      "a negative decimalsBelow",
      { ...PILL, units: [{ decimalsBelow: -1, size: 1000, suffix: "k" }] },
    ],
    ["a most of 0", { ...PILL, units: [{ most: 0, size: 1000, suffix: "k" }] }],
  ])("refuses %s", (_, options) => {
    expect(() => compactCount(options, 5)).toThrow(RangeError);
  });

  it("refuses a count groupedCount refuses", () => {
    expect(() => compactCount(PILL, -5)).toThrow(RangeError);
  });
});
