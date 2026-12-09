// Math.min(maximum, Math.max(minimum, value)), without sorting or sanitizing inputs.
// NaN propagates. Reversed bounds return maximum for a non-NaN value.
export function clamp(minimum: number, maximum: number, value: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

// Math.max(minimum, Math.min(maximum, value)), without sorting or sanitizing inputs.
// NaN propagates. Reversed bounds return minimum for a non-NaN value, where clamp returns maximum.
export function clampFromMinimum(minimum: number, maximum: number, value: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

// value held between 0 and 1.
export function clamp01(value: number): number {
  return clamp(0, 1, value);
}

// Unclamped linear interpolation, including extrapolation and IEEE non-finite arithmetic.
export function lerp(from: number, to: number, fraction: number): number {
  return from + (to - from) * fraction;
}

// value moved toward target by at most step: target once within step of it. A negative step
// moves value away from target.
export function approach(target: number, step: number, value: number): number {
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step);
}

// ((value % modulus) + modulus) % modulus, never throwing. A finite value and a positive finite
// modulus give a result in [0, modulus), +0 for -0 and for negative multiples. A NaN or infinite
// argument, or a zero modulus, gives NaN. A negative modulus gives a result in (modulus, 0].
export function modulo(modulus: number, value: number): number {
  return ((value % modulus) + modulus) % modulus;
}
