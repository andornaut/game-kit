// Guards for values JSON.parse returns, typed as unknown, such as data files, saves and fetched
// records. Each checks only the value it is given and never throws.
import type { Point } from "./rect.ts";

// An object other than null or an array: a JSON object.
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// value as a JSON object, or undefined for anything else, for optional chaining through fields.
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return isRecord(value) ? value : undefined;
}

// A number other than NaN or an infinity.
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// A finite number above 0.
export function isPositive(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

// A finite number of 0 or more, -0 included.
export function isNonnegative(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

// A safe integer of 0 or more, -0 included.
export function isNonnegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

// A number from 0 to 1, both included.
export function isFraction(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

// A string of at least one UTF-16 code unit. Whitespace counts.
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

// "#rrggbb" in either case, which colour.hexColour reads as 0xrrggbb. Other CSS colour forms,
// such as "#rgb" or "#rrggbbaa", are not.
export function isHexColour(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

// A JSON object whose fields named by keys are each finite numbers. Other fields are not checked.
export function hasFiniteFields<Key extends string>(
  keys: readonly Key[],
  value: unknown,
): value is Record<Key, number> {
  return isRecord(value) && keys.every((key) => isFiniteNumber(value[key]));
}

// An array of exactly two finite numbers.
export function isFinitePair(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1])
  );
}

// A finite pair [x, y] as a point, or undefined for anything else.
export function readPoint(value: unknown): Point | undefined {
  return isFinitePair(value) ? { x: value[0], y: value[1] } : undefined;
}
