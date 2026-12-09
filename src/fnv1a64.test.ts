import { describe, expect, it } from "vitest";

import { fnv1a64, fnv1a64Hasher } from "./fnv1a64.ts";

// Verbatim game copy, the oracle: Chibi src/ai/trace.ts fnv1a64Hasher.
const HALF = 0x1_0000_0000;
const PRIME_LOW = 0x1b3;
function chibiHasher() {
  let high = 0xcbf29ce4;
  let low = 0x84222325;
  const feed = (byte: number) => {
    low = (low ^ byte) >>> 0;
    const product = low * PRIME_LOW;
    high = (Math.imul(high, PRIME_LOW) + (low << 8) + Math.floor(product / HALF)) >>> 0;
    low = product % HALF;
  };
  return {
    digest: () => `${high.toString(16).padStart(8, "0")}${low.toString(16).padStart(8, "0")}`,
    feed,
    feedText: (text: string) => {
      for (let index = 0; index < text.length; index++) {
        let code = text.charCodeAt(index);
        const next = text.charCodeAt(index + 1);
        if (code >= 0xd800 && code < 0xdc00 && next >= 0xdc00 && next < 0xe000) {
          code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
          index++;
        }
        if (code < 0x80) {
          feed(code);
        } else if (code < 0x800) {
          feed(0xc0 | (code >> 6));
          feed(0x80 | (code & 0x3f));
        } else if (code < 0x10000) {
          feed(0xe0 | (code >> 12));
          feed(0x80 | ((code >> 6) & 0x3f));
          feed(0x80 | (code & 0x3f));
        } else {
          feed(0xf0 | (code >> 18));
          feed(0x80 | ((code >> 12) & 0x3f));
          feed(0x80 | ((code >> 6) & 0x3f));
          feed(0x80 | (code & 0x3f));
        }
      }
    },
  };
}

const TEXTS = [
  "",
  "a",
  "foobar",
  "tick 12 x=3.5 y=-0.25 grounded",
  "café € \u{1f43e}",
  "\ud800",
  "x\udc00y",
  "\ud83d",
  "\udfff𐀀",
  "߿ࠀ￿",
  "x".repeat(1000),
];

describe("fnv1a64", () => {
  it("gives the FNV-1a 64 reference values", () => {
    expect(fnv1a64("")).toBe("cbf29ce484222325");
    expect(fnv1a64("a")).toBe("af63dc4c8601ec8c");
    expect(fnv1a64("foobar")).toBe("85944171f73967e8");
  });

  it("matches Chibi's trace hasher bit for bit, lone surrogates included", () => {
    for (const text of TEXTS) {
      const chibi = chibiHasher();
      chibi.feedText(text);
      expect(fnv1a64(text)).toBe(chibi.digest());
    }
  });

  it("streams bytes and text with running digests, as Chibi's trace recorder does", () => {
    const kit = fnv1a64Hasher();
    const chibi = chibiHasher();
    for (const text of TEXTS) {
      kit.feedText(text);
      kit.feed(0x0a);
      chibi.feedText(text);
      chibi.feed(0x0a);
      expect(kit.digest()).toBe(chibi.digest());
    }
    for (let byte = 0; byte < 256; byte++) {
      kit.feed(byte);
      chibi.feed(byte);
    }
    expect(kit.digest()).toBe(chibi.digest());
  });
});
