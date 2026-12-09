// A device switch setting as Web Storage holds it: "on" or "off".

export type StoredSwitch = "off" | "on";

// The switch a stored value holds: true for exactly "on", false for exactly "off", and undefined
// for anything else, null (nothing stored) included, so the caller's default applies.
export function decodeSwitch(stored: string | null): boolean | undefined {
  return stored === "on" ? true : stored === "off" ? false : undefined;
}

export function encodeSwitch(on: boolean): StoredSwitch {
  return on ? "on" : "off";
}
