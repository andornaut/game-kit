import { itemAt } from "./arrays.ts";

// A source of floats in [0, 1). Everything random takes one, so a seed reproduces a run.
export type Random = () => number;

// mulberry32: a 32-bit generator whose sequence is fixed by its seed.
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// An integer in [min, max).
export function randomInt(random: Random, min: number, max: number): number {
  return min + Math.floor(random() * (max - min));
}

export function randomPick<T>(random: Random, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error("randomPick needs at least one item");
  }
  return itemAt(items, randomInt(random, 0, items.length));
}

// One of items, drawn with one draw, each as likely as its weight. Throws RangeError, before
// drawing, unless there is one weight per item, each finite and at least 0, with a positive
// finite total.
export function weightedPick<T>(
  random: Random,
  items: readonly T[],
  weights: readonly number[],
): T {
  if (weights.length !== items.length) {
    throw new RangeError(`weightedPick has ${weights.length} weights for ${items.length} items`);
  }
  let total = 0;
  for (const [i, weight] of weights.entries()) {
    if (!(Number.isFinite(weight) && weight >= 0)) {
      throw new RangeError(`weightedPick weights[${i}] is ${String(weight)}, not finite and >= 0`);
    }
    total += weight;
  }
  if (!(total > 0 && Number.isFinite(total))) {
    throw new RangeError(`weightedPick weights total ${total}, not a positive finite number`);
  }
  let roll = random() * total;
  for (const [i, item] of items.entries()) {
    roll -= weights[i] ?? 0;
    if (roll < 0) {
      return item;
    }
  }
  return itemAt(items, items.length - 1);
}

// A whole number whose mean is expected: expected's whole part, and one more at its fractional
// part's chance, drawn from random only when it has one.
export function chanceRound(random: Random, expected: number): number {
  const whole = Math.floor(expected);
  const part = expected - whole;
  return whole + (part > 0 && random() < part ? 1 : 0);
}

// The items in an order drawn from random, each order as likely (Fisher-Yates).
export function shuffled<T>(random: Random, items: readonly T[]): T[] {
  const order = [...items];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j] as T, order[i] as T];
  }
  return order;
}

// True with the given probability: never at 0, always at 1.
export function chance(random: Random, probability: number): boolean {
  return random() < probability;
}

// The 32-bit FNV offset basis, 2166136261.
export const FNV_BASIS = 0x811c9dc5;

// 32-bit FNV-1a over text's UTF-16 code units from basis (FNV_BASIS, or FNV_BASIS ^ salt), as an
// unsigned integer, with no finalizer: empty text gives basis >>> 0.
export function fnv1a(basis: number, text: string): number {
  let hash = basis;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  }
  return hash >>> 0;
}

// FNV-1a over the name, starting from the seed mixed into the offset basis, then the murmur3
// finalizer to spread nearby inputs. Every step is a bijection on 32 bits, so for one name,
// different seeds always give different stream seeds.
export function streamSeed(seed: number, name: string): number {
  let hash = fnv1a(FNV_BASIS ^ seed, name);
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);
  return (hash ^ (hash >>> 16)) >>> 0;
}

// One seed feeds several named streams, each its own generator, so an extra draw in one
// stream never shifts the sequence of another. Any name works, so a caller can split a
// stream further, such as one per zone.
export function randomStream(seed: number, name: string): Random {
  return seededRandom(streamSeed(seed, name));
}

// A 32-bit hash of the integer cell (x, y) from seed: seed ^ Math.imul(x, 374761393) ^
// Math.imul(y, 668265263), mixed by Math.imul(n ^ (n >>> 13), 1274126177) and n ^ (n >>> 16),
// as an unsigned integer.
export function cellHash(seed: number, x: number, y: number): number {
  let n = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}

// cellHash with the seed and the two products added (to 32 bits) instead of combined by XOR.
export function cellHashSum(seed: number, x: number, y: number): number {
  let n = (seed + Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n ^ (n >>> 16)) >>> 0;
}
