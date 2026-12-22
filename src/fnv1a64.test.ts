import { describe, expect, it } from "vitest";

import { fnv1a64, fnv1a64Hasher } from "./fnv1a64.ts";

// FNV-1a 64 over bytes in BigInt arithmetic.
function bigFnv1a64(bytes: Iterable<number>): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of bytes) {
    hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}

const utf8 = (text: string) => new TextEncoder().encode(text);

// Well-formed text of one to four UTF-8 bytes a code point, at each length's first and last.
const TEXTS = [
  "",
  "tick 12 x=3.5 y=-0.25 grounded",
  "caf\u00e9 \u20ac \u{1f43e}",
  "\u007f\u0080\u07ff\u0800\uffff\u{10000}\u{10ffff}",
  "x".repeat(1000),
];

describe("fnv1a64", () => {
  it("gives the FNV-1a 64 reference values", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("foobar")).toBe("85944171f73967e8");
  });

  it("hashes the UTF-8 bytes of well-formed text", () => {
    for (const text of TEXTS) {
      expect(fnv1a64(text)).toBe(bigFnv1a64(utf8(text)));
    }
  });

  it("encodes a lone surrogate as its own three bytes", () => {
    expect(fnv1a64("\ud800")).toBe(bigFnv1a64([0xed, 0xa0, 0x80]));
    expect(fnv1a64("x\udc00y")).toBe(bigFnv1a64([0x78, 0xed, 0xb0, 0x80, 0x79]));
  });

  it("streams bytes and text with running digests", () => {
    const hasher = fnv1a64Hasher();
    const fed: number[] = [];
    for (const text of TEXTS) {
      hasher.feedText(text);
      hasher.feed(0x0a);
      fed.push(...utf8(text), 0x0a);
      expect(hasher.digest()).toBe(bigFnv1a64(fed));
    }
    for (let byte = 0; byte < 256; byte++) {
      hasher.feed(byte);
      fed.push(byte);
    }
    expect(hasher.digest()).toBe(bigFnv1a64(fed));
  });
});
