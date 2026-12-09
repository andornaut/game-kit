// FNV-1a 64 over bytes, fed one at a time or as text's UTF-8 bytes. The 64-bit state is kept as
// two 32-bit halves; the prime is 2^40 + 0x1b3, and each product is exact.
export interface Fnv1a64Hasher {
  // The hash of every byte fed so far, as 16 lowercase hex digits. Feeding may continue.
  readonly digest: () => string;
  // Mixes in one byte, an integer from 0 to 255.
  readonly feed: (byte: number) => void;
  // Feeds text's UTF-8 bytes, by code point. A lone surrogate is encoded as its own three bytes.
  readonly feedText: (text: string) => void;
}

// A hasher starting from the FNV-1a 64 offset basis.
export function fnv1a64Hasher(): Fnv1a64Hasher {
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  const feed = (byte: number) => {
    lo = (lo ^ byte) >>> 0;
    const low = lo * 0x1b3;
    const carry = Math.floor(low / 0x100000000);
    hi = (hi * 0x1b3 + carry + ((lo << 8) >>> 0)) >>> 0;
    lo = low >>> 0;
  };
  const feedText = (text: string) => {
    for (const char of text) {
      const code = char.codePointAt(0) as number;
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
  };
  return {
    digest: () => hi.toString(16).padStart(8, "0") + lo.toString(16).padStart(8, "0"),
    feed,
    feedText,
  };
}

// FNV-1a 64 over the UTF-8 bytes of text, as 16 lowercase hex digits.
export function fnv1a64(text: string): string {
  const hasher = fnv1a64Hasher();
  hasher.feedText(text);
  return hasher.digest();
}
