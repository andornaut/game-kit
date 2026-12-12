import { describe, expect, it } from "vitest";

import {
  type ButtonFaceInsets,
  buttonGroupSize,
  type ButtonMetrics,
  type ButtonSize,
} from "./buttonLayout.ts";

// Synthetic measurements exercise geometry without prescribing product metrics or labels.
const tokens = {
  compact: { height: 24, minWidth: 24, paddingX: 4, paddingY: 2 },
  standard: { height: 40, minWidth: 60, paddingX: 10, paddingY: 5 },
} satisfies Record<string, ButtonMetrics>;
const labels: ButtonSize[] = [
  { height: 10, width: 20 },
  { height: 30, width: 75 },
];
const size = buttonGroupSize(tokens, { labels, size: "standard" });

describe("buttonGroupSize", () => {
  it("derives a shared width from the widest measured label and horizontal padding", () => {
    expect(size).toEqual({ height: 40, width: 95 });
    expect(buttonGroupSize(tokens, { labels: [...labels].reverse(), size: "standard" })).toEqual(
      size,
    );
  });

  it("uses the named token's minimum for a short label or an empty group", () => {
    expect(buttonGroupSize(tokens, { labels: [labels[0]!], size: "standard" })).toEqual({
      height: 40,
      width: 60,
    });
    expect(buttonGroupSize(tokens, { labels: [], size: "compact" })).toEqual({
      height: 24,
      width: 24,
    });
  });

  it("includes horizontal padding even when the minimum width is smaller", () => {
    expect(
      buttonGroupSize(
        { narrow: { ...tokens.compact, minWidth: 0 } },
        { labels: [], size: "narrow" },
      ),
    ).toEqual({ height: 24, width: 8 });
  });

  it("rejects an inherited property as a token", () => {
    expect(() => buttonGroupSize(tokens, { labels, size: "toString" })).toThrow(RangeError);
  });

  it("grows the shared height for a caller-measured wrapped label", () => {
    expect(
      buttonGroupSize(tokens, { labels: [{ height: 31, width: 20 }], size: "standard" }),
    ).toEqual({ height: 41, width: 60 });
  });

  it.each<keyof ButtonMetrics>(["height", "minWidth", "paddingX", "paddingY"])(
    "rejects invalid %s metrics",
    (field) => {
      for (const value of [-1, NaN, Infinity, -Infinity]) {
        expect(() =>
          buttonGroupSize(
            { invalid: { ...tokens.standard, [field]: value } },
            { labels, size: "invalid" },
          ),
        ).toThrow(RangeError);
      }
    },
  );

  it("grows beyond the minimum height when padding requires it", () => {
    expect(
      buttonGroupSize(
        { invalid: { ...tokens.standard, paddingY: 21 } },
        { labels: [], size: "invalid" },
      ),
    ).toEqual({ height: 42, width: 60 });
  });

  it.each<keyof ButtonSize>(["width", "height"])("rejects invalid label %s", (axis) => {
    for (const value of [-1, NaN, Infinity, -Infinity]) {
      expect(() =>
        buttonGroupSize(tokens, {
          labels: [{ ...{ height: 10, width: 10 }, [axis]: value }],
          size: "standard",
        }),
      ).toThrow(RangeError);
    }
  });
});

describe("face insets", () => {
  const faceInsets: ButtonFaceInsets = { bottom: 8, left: 3, right: 7, top: 2 };
  const insetSize = buttonGroupSize(tokens, { faceInsets, labels, size: "standard" });

  it("includes authored face insets in both shared outer dimensions", () => {
    expect(insetSize).toEqual({ height: 50, width: 105 });
    expect(
      buttonGroupSize(tokens, {
        faceInsets,
        labels: [
          { height: 60, width: 15 },
          { height: 10, width: 100 },
        ],
        size: "standard",
      }),
    ).toEqual({ height: 80, width: 130 });
  });

  it.each<keyof ButtonFaceInsets>(["top", "right", "bottom", "left"])(
    "rejects invalid %s insets",
    (side) => {
      for (const value of [-1, NaN, Infinity, -Infinity]) {
        const invalid = { ...faceInsets, [side]: value };
        expect(() =>
          buttonGroupSize(tokens, { faceInsets: invalid, labels, size: "standard" }),
        ).toThrow(RangeError);
      }
    },
  );

  it("rejects overflowing inset sums", () => {
    const huge = { ...faceInsets, left: Number.MAX_VALUE, right: Number.MAX_VALUE };
    expect(() => buttonGroupSize(tokens, { faceInsets: huge, labels, size: "standard" })).toThrow(
      RangeError,
    );
  });

  it("rejects a token group with no usable face", () => {
    expect(() =>
      buttonGroupSize(
        { empty: { height: 0, minWidth: 0, paddingX: 0, paddingY: 0 } },
        { faceInsets, labels: [], size: "empty" },
      ),
    ).toThrow(RangeError);
  });
});
