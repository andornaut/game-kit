import { describe, expect, it, vi } from "vitest";

import {
  cellHash,
  cellHashSum,
  chance,
  chanceRound,
  FNV_BASIS,
  fnv1a,
  randomInt,
  randomPick,
  randomStream,
  seededRandom,
  shuffled,
  streamSeed,
  weightedPick,
} from "./random.ts";

const take = (count: number, random: () => number) => Array.from({ length: count }, random);

describe("seededRandom", () => {
  it("repeats the same sequence for the same seed and varies with the seed", () => {
    expect(take(10, seededRandom(42))).toEqual(take(10, seededRandom(42)));
    expect(take(10, seededRandom(1))).not.toEqual(take(10, seededRandom(2)));
  });

  it("draws the mulberry32 sequence of its seed, taken as an unsigned 32-bit integer", () => {
    expect(take(4, seededRandom(42))).toEqual([
      0.6011037519201636, 0.44829055899754167, 0.8524657934904099, 0.6697340414393693,
    ]);
    expect(seededRandom(-1)()).toBe(0.8964226141106337);
    expect(seededRandom(-1)()).toBe(seededRandom(0xffffffff)());
  });

  it("stays in [0, 1)", () => {
    const values = take(16, seededRandom(7));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });
});

describe("randomInt", () => {
  it("maps the ends of [0, 1) to min and max - 1", () => {
    expect(randomInt(() => 0, 2, 6)).toBe(2);
    expect(randomInt(() => 0.9999, 2, 6)).toBe(5);
  });
});

describe("randomPick", () => {
  it("picks each item by where the random value falls", () => {
    expect(randomPick(() => 0, ["a", "b", "c"])).toBe("a");
    expect(randomPick(() => 0.5, ["a", "b", "c"])).toBe("b");
    expect(randomPick(() => 0.99, ["a", "b", "c"])).toBe("c");
  });
});

describe("weightedPick", () => {
  it.each([
    { draw: 0, picked: "a" },
    { draw: 0.2, picked: "b" },
    { draw: 0.8, picked: "c" },
  ])("picks $picked at a draw of $draw, each item as likely as its weight", ({ draw, picked }) => {
    expect(weightedPick(() => draw, ["a", "b", "c"], [1, 3, 1])).toBe(picked);
  });

  it("never picks an item of weight 0", () => {
    expect(weightedPick(() => 0, ["a", "b"], [0, 2])).toBe("b");
    expect(weightedPick(() => 0.999, ["a", "b"], [2, 0])).toBe("a");
  });

  it.each([
    ["fewer weights than items", ["a", "b"], [1], "weightedPick has 1 weights for 2 items"],
    ["more weights than items", ["a"], [1, 1], "weightedPick has 2 weights for 1 items"],
    [
      "a negative weight",
      ["a", "b"],
      [2, -1],
      "weightedPick weights[1] is -1, not finite and >= 0",
    ],
    ["a NaN weight", ["a", "b"], [NaN, 1], "weightedPick weights[0] is NaN, not finite and >= 0"],
    [
      "an infinite weight",
      ["a", "b"],
      [1, Infinity],
      "weightedPick weights[1] is Infinity, not finite and >= 0",
    ],
    [
      "all-zero weights",
      ["a", "b"],
      [0, 0],
      "weightedPick weights total 0, not a positive finite number",
    ],
    ["no items", [], [], "weightedPick weights total 0, not a positive finite number"],
    [
      "a total that overflows",
      ["a", "b"],
      [Number.MAX_VALUE, Number.MAX_VALUE],
      "weightedPick weights total Infinity, not a positive finite number",
    ],
  ])("throws RangeError before drawing for %s", (_case, items, weights, message) => {
    const random = vi.fn(() => 0);
    expect(() => weightedPick(random, items, weights)).toThrow(new RangeError(message));
    expect(random).not.toHaveBeenCalled();
  });
});

describe("chance", () => {
  it("is true for a draw below the probability: never at 0, always at 1", () => {
    expect([chance(() => 0.49, 0.5), chance(() => 0.5, 0.5)]).toEqual([true, false]);
    expect(chance(() => 0, 0)).toBe(false);
    expect(chance(() => 0.9999999999999999, 1)).toBe(true);
  });
});

describe("chanceRound", () => {
  // A draw under the fractional part adds one; a whole number draws nothing.
  it.each([
    { draw: 0.49, draws: 1, expected: 0.5, rounded: 1 },
    { draw: 0.5, draws: 1, expected: 0.5, rounded: 0 },
    { draw: 0, draws: 0, expected: 2, rounded: 2 },
  ])(
    "rounds $expected to $rounded at a draw of $draw, drawing $draws times",
    ({ draw, draws, expected, rounded }) => {
      let made = 0;
      const random = () => {
        made += 1;
        return draw;
      };
      expect(chanceRound(random, expected)).toBe(rounded);
      expect(made).toBe(draws);
    },
  );
});

describe("shuffled", () => {
  it("reorders items without changing the source", () => {
    const items = Object.freeze(["a", "b", "c"]);
    expect(shuffled(() => 0, items)).toEqual(["b", "c", "a"]);
    expect(items).toEqual(["a", "b", "c"]);
  });
});

const NAMES = ["scenery", "spawns-1"];

describe("randomStream", () => {
  it("repeats a stream's sequence for its seed and name, whatever other streams draw", () => {
    const untouched = randomStream(7, "scenery");
    const disturbed = randomStream(7, "scenery");
    take(13, randomStream(7, "spawns-1"));
    expect(take(20, disturbed)).toEqual(take(20, untouched));
  });

  it("gives each stream a sequence of its own", () => {
    const sequences = NAMES.map((name) => take(10, randomStream(7, name)).join());
    expect(new Set([...sequences, take(10, seededRandom(7)).join()]).size).toBe(NAMES.length + 1);
  });
});

// FNV-1a 32 over UTF-16 code units in BigInt arithmetic, with no Math.imul.
function bigFnv1a(basis: number, text: string): number {
  let hash = BigInt(basis >>> 0);
  for (let index = 0; index < text.length; index++) {
    hash = ((hash ^ BigInt(text.charCodeAt(index))) * 16777619n) & 0xffffffffn;
  }
  return Number(hash);
}

// Fixed edge cases (empty, NUL, non-ASCII, a surrogate pair, lone surrogates, U+FFFF) and seeded
// strings of any UTF-16 code units.
const TEXTS = (() => {
  const random = seededRandom(124);
  const generated = Array.from({ length: 400 }, () =>
    String.fromCharCode(
      ...Array.from({ length: randomInt(random, 0, 24) }, () =>
        random() < 0.5 ? randomInt(random, 0, 128) : randomInt(random, 0, 0x10000),
      ),
    ),
  );
  return [
    "",
    "\0",
    "a",
    "foobar",
    "ship-17",
    "caf\u00e9",
    "\u65e5\u672c",
    "\u{1f415}",
    "\ud800",
    "\udfff",
    "\uffff",
    "x".repeat(1000),
    ...generated,
  ];
})();

const SALTS = [0, 1, -1, 7, 12345, 0x7fffffff, -0x80000000, 2 ** 31, 2 ** 32 + 5, -2166136261, 1.5];

describe("fnv1a", () => {
  it.each([
    ["", 0x811c9dc5],
    ["a", 0xe40c292c],
    ["foobar", 0xbf9cf968],
  ])("hashes %j to the published FNV-1a 32 value %d", (text, expected) => {
    expect(FNV_BASIS).toBe(2166136261);
    expect(fnv1a(FNV_BASIS, text)).toBe(expected);
  });

  it("matches 32-bit FNV-1a over UTF-16 code units for any text and salted basis", () => {
    for (const salt of SALTS) {
      for (const text of TEXTS) {
        expect(fnv1a(FNV_BASIS ^ salt, text)).toBe(bigFnv1a(FNV_BASIS ^ salt, text));
      }
    }
    expect(fnv1a(FNV_BASIS, "caf\u00e9")).toBe(856211068);
    expect(fnv1a(FNV_BASIS ^ 7, "ship-17")).toBe(152130375);
  });

  it("takes the basis as its int32, and returns it unsigned for empty text", () => {
    for (const basis of [FNV_BASIS, -1, -0x80000000, 2 ** 32 + 3, 1.75, -7.5]) {
      expect(fnv1a(basis, "")).toBe(basis >>> 0);
      for (const text of TEXTS) {
        expect(fnv1a(basis, text)).toBe(fnv1a(basis | 0, text));
      }
    }
  });
});

describe("streamSeed", () => {
  it("gives the fixed seed of each seed and name", () => {
    expect(streamSeed(7, "scenery")).toBe(1198043241);
    expect(streamSeed(7, "spawns-1")).toBe(299372382);
    expect(streamSeed(8, "scenery")).toBe(454729128);
    expect(streamSeed(-1, "")).toBe(1787214203);
  });
});

describe("cellHash", () => {
  it("gives the fixed unsigned hash of each seed and cell, negative cells included", () => {
    expect(cellHash(0, 0, 0)).toBe(0);
    expect(cellHash(1, 2, 3)).toBe(2889608581);
    expect(cellHash(7, -1, 640)).toBe(467894808);
    expect(cellHash(0x9e3779b9, 65535, -70000)).toBe(3158272201);
  });
});

describe("cellHashSum", () => {
  it("gives the fixed unsigned hash of each seed and cell, sums past 32 bits included", () => {
    expect(cellHashSum(0, 0, 0)).toBe(0);
    expect(cellHashSum(1, 2, 3)).toBe(3707239131);
    expect(cellHashSum(7, -1, 640)).toBe(878649957);
    expect(cellHashSum(2 ** 31 - 1, 2 ** 31 - 1, 1)).toBe(336021230);
  });

  it("differs from cellHash once both products are nonzero", () => {
    expect(cellHashSum(7, 0, 0)).toBe(cellHash(7, 0, 0));
    expect(cellHashSum(0, 3, 5)).not.toBe(cellHash(0, 3, 5));
  });
});
