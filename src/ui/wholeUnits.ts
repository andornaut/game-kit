// Whole-unit length checks shared by the UI layouts. Not a package export.

// Throws RangeError unless value is a whole number of units, at least least.
export function checkWholeUnits(name: string, least: number, value: number): void {
  if (!Number.isInteger(value) || value < least) {
    throw new RangeError(`${name} must be a whole number of units, at least ${least}`);
  }
}

// As checkWholeUnits, accepting undefined for an omitted length.
export function checkOptionalWholeUnits(
  name: string,
  least: number,
  value: number | undefined,
): void {
  if (value !== undefined) {
    checkWholeUnits(name, least, value);
  }
}
