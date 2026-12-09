import { describe, expect, it } from "vitest";

import {
  type FieldTable,
  fillLine,
  fillNamesWith,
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

  // Chibi and Ada reject unknown names, so a malformed one must reach them.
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

  // Archie matches the placeholders pattern, so other braces stay text.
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
