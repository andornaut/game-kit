import { describe, expect, it } from "vitest";

import {
  cellHash,
  cellHashSum,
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

// Verbatim copies of the games' FNV-1a loops and of streamSeed before it used fnv1a, as oracles.
const ORACLES = {
  // Ada src/data/enemyRandom.ts: the hash prefix of enemyRandom, whose state is used unmasked.
  adaEnemyRandom: (key: string): number => {
    let state = 2166136261;
    for (let index = 0; index < key.length; index++) {
      state = Math.imul(state ^ key.charCodeAt(index), 16777619);
    }
    return state >>> 0;
  },
  // Ada src/model/flight/enemyStep.ts offscreenStepDue.
  adaEnemyStep: (id: string): number => {
    let hash = 2166136261;
    for (let index = 0; index < id.length; index++) {
      hash = Math.imul(hash ^ id.charCodeAt(index), 16777619);
    }
    return hash >>> 0;
  },
  // Ada src/art/whaleArt.ts whalePhase.
  adaWhaleArt: (id: string): number => {
    let n = 2166136261;
    for (let index = 0; index < id.length; index++) {
      n = Math.imul(n ^ id.charCodeAt(index), 16777619);
    }
    return n >>> 0;
  },
  // Ada src/art/worldArt.ts loopPhase.
  adaWorldArt: (id: string): number => {
    let n = 2166136261;
    for (let index = 0; index < id.length; index++) {
      n = Math.imul(n ^ id.charCodeAt(index), 16777619);
    }
    return n >>> 0;
  },
  // Archie src/sim/matrix.ts hashSeed.
  archieHashSeed: (text: string): number => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
      hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    }
    return hash >>> 0;
  },
};

// Ada src/model/ai/course.ts seeded, before its division by 2 ** 32.
function adaCourse(id: string, salt: number): number {
  let value = 2166136261 ^ salt;
  for (let index = 0; index < id.length; index++) {
    value = Math.imul(value ^ id.charCodeAt(index), 16777619);
  }
  return value >>> 0;
}

// Ada src/data/enemyRandom.ts enemyRandom.
function adaEnemyRandom(key: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < key.length; index++) {
    state = Math.imul(state ^ key.charCodeAt(index), 16777619);
  }
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mix = Math.imul(state ^ (state >>> 15), 1 | state);
    mix = (mix + Math.imul(mix ^ (mix >>> 7), 61 | mix)) ^ mix;
    return ((mix ^ (mix >>> 14)) >>> 0) / 4294967296;
  };
}

function previousStreamSeed(seed: number, name: string): number {
  let hash = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < name.length; i++) {
    hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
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

  it.each(Object.entries(ORACLES))("matches %s bit for bit", (_name, oracle) => {
    for (const text of TEXTS) {
      expect(fnv1a(FNV_BASIS, text)).toBe(oracle(text));
    }
  });

  it("matches Ada's salted course seed for any salt, negative and non-int32 included", () => {
    for (const salt of SALTS) {
      for (const text of TEXTS) {
        expect(fnv1a(FNV_BASIS ^ salt, text)).toBe(adaCourse(text, salt));
      }
    }
  });

  it("takes the basis as its int32, and returns it unsigned for empty text", () => {
    for (const basis of [FNV_BASIS, -1, -0x80000000, 2 ** 32 + 3, 1.75, -7.5]) {
      expect(fnv1a(basis, "")).toBe(basis >>> 0);
      for (const text of TEXTS) {
        expect(fnv1a(basis, text)).toBe(fnv1a(basis | 0, text));
      }
    }
  });

  it("seeds seededRandom with the stream of Ada's enemyRandom", () => {
    for (const text of TEXTS.slice(0, 60)) {
      expect(take(8, seededRandom(fnv1a(FNV_BASIS, text)))).toEqual(take(8, adaEnemyRandom(text)));
    }
  });
});

describe("streamSeed", () => {
  it("is unchanged by hashing through fnv1a", () => {
    for (const seed of [...SALTS, 42, -42, 2 ** 53, NaN]) {
      for (const text of TEXTS) {
        expect(streamSeed(seed, text)).toBe(previousStreamSeed(seed, text));
      }
    }
  });
});

// Verbatim game copies, the oracles.
// Ada src/model/flight/debrisMotion.ts hash (tools/pacing-sim.ts cellHash is the same).
function adaHash(seed: number, x: number, y: number): number {
  let n = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
// Archie src/road/roadside.ts noiseBits, noiseRow, noiseByte and noise.
function archieNoiseBits(row: number, column: number): number {
  const h = (Math.imul(column, 374761393) + row) | 0;
  const mixed = Math.imul(h ^ (h >>> 13), 1274126177);
  return mixed ^ (mixed >>> 16);
}
function archieNoiseRow(row: number): number {
  return Math.imul(row, 668265263);
}
function archieNoiseByte(row: number, column: number): number {
  return (archieNoiseBits(row, column) >>> 8) & 0xff;
}
function archieNoise(a: number, b: number): number {
  return (archieNoiseBits(archieNoiseRow(b), a) & 0xffff) / 65536;
}
// Archie art/tools/backdrops/common.ts noise.
function archieBackdropNoise(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) & 0xffff) / 65536;
}

const CELLS = [-70000, -1023, -1, 0, 1, 2, 37, 640, 65535, 2 ** 31 - 1];

describe("cellHash", () => {
  it("matches Ada's copies bit for bit", () => {
    for (const seed of [0, 1, 0x9e3779b9, -5, 2 ** 31]) {
      for (const x of CELLS) {
        for (const y of CELLS) {
          expect(cellHash(seed, x, y)).toBe(adaHash(seed, x, y));
        }
      }
    }
    expect(cellHash(0, 0, 0)).toBe(0);
  });
});

describe("cellHashSum", () => {
  it("matches Archie's added form at seed 0 bit for bit", () => {
    for (const x of CELLS) {
      for (const y of CELLS) {
        const hash = cellHashSum(0, x, y);
        expect(hash).toBe(archieNoiseBits(archieNoiseRow(y), x) >>> 0);
        expect((hash >>> 8) & 0xff).toBe(archieNoiseByte(archieNoiseRow(y), x));
        expect((hash & 0xffff) / 65536).toBe(archieNoise(x, y));
        expect((hash & 0xffff) / 65536).toBe(archieBackdropNoise(x, y));
      }
    }
  });

  it("differs from cellHash once both products are nonzero", () => {
    expect(cellHashSum(7, 0, 0)).toBe(cellHash(7, 0, 0));
    expect(cellHashSum(0, 3, 5)).not.toBe(cellHash(0, 3, 5));
  });
});
