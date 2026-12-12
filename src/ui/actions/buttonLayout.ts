import type { Rect } from "../../rect.ts";

export type ButtonSize = Readonly<Pick<Rect, "width" | "height">>;
export type ButtonRole = "primary" | "secondary" | "navigation";
export type ButtonPlacement = "top" | "center" | "footer";

// Named metrics, measurements and coordinate units belong to the caller.
export interface ButtonMetrics {
  readonly height: number;
  readonly minWidth: number;
  readonly paddingX: number;
  readonly paddingY: number;
}

// Insets from the outer artwork bounds to its label-bearing face, in caller units.
export interface ButtonFaceInsets {
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly top: number;
}

const NO_FACE_INSETS: ButtonFaceInsets = { bottom: 0, left: 0, right: 0, top: 0 };

function nonnegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be finite and nonnegative`);
  }
}

function validateSize(name: string, size: ButtonSize): void {
  nonnegative(`${name}.width`, size.width);
  nonnegative(`${name}.height`, size.height);
}

function validateMetrics(metrics: ButtonMetrics): void {
  nonnegative("metrics.height", metrics.height);
  nonnegative("metrics.minWidth", metrics.minWidth);
  nonnegative("metrics.paddingX", metrics.paddingX);
  nonnegative("metrics.paddingY", metrics.paddingY);
}

function validateInsets(insets: ButtonFaceInsets): void {
  for (const side of ["top", "right", "bottom", "left"] as const) {
    nonnegative(`faceInsets.${side}`, insets[side]);
  }
  nonnegative("horizontal face insets", insets.left + insets.right);
  nonnegative("vertical face insets", insets.top + insets.bottom);
}

function requiredSize(
  metrics: ButtonMetrics,
  insets: ButtonFaceInsets,
  label: ButtonSize,
): ButtonSize {
  validateSize("label", label);
  const size = {
    height: Math.max(
      metrics.height,
      label.height + 2 * metrics.paddingY + insets.top + insets.bottom,
    ),
    width: Math.max(
      metrics.minWidth,
      label.width + 2 * metrics.paddingX + insets.left + insets.right,
    ),
  };
  validateSize("required size", size);
  return size;
}

function validateFace(insets: ButtonFaceInsets, size: ButtonSize): void {
  const face = {
    height: size.height - insets.top - insets.bottom,
    width: size.width - insets.left - insets.right,
  };
  if (face.height <= 0 || face.width <= 0) {
    throw new RangeError("Button must have a usable face inside its outer bounds");
  }
}

// Use the returned size for every member of a repeated group. Empty groups still return the
// token's minimum padded outer size. Measured wrapped labels grow the shared height beyond the
// token minimum. Labels never wrap, shrink or clip here; wrapping belongs to the caller.
export function buttonGroupSize(
  tokens: Readonly<Record<string, ButtonMetrics>>,
  group: {
    readonly faceInsets?: ButtonFaceInsets;
    readonly labels: readonly ButtonSize[];
    readonly size: string;
  },
): ButtonSize {
  if (!Object.hasOwn(tokens, group.size)) {
    throw new RangeError(`Unknown button size: ${group.size}`);
  }
  const metrics = tokens[group.size]!;
  validateMetrics(metrics);
  const insets = group.faceInsets ?? NO_FACE_INSETS;
  validateInsets(insets);
  let { height, width } = requiredSize(metrics, insets, { height: 0, width: 0 });
  for (const label of group.labels) {
    const required = requiredSize(metrics, insets, label);
    height = Math.max(height, required.height);
    width = Math.max(width, required.width);
  }
  const size = { height, width };
  validateFace(insets, size);
  return size;
}
