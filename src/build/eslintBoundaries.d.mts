// Declarations for eslintBoundaries.mjs, which ESLint loads as plain JavaScript.
import type { Linter } from "eslint";

// The files outside except may not import what forbid names.
export interface Boundary {
  readonly except: readonly string[];
  readonly forbid: { readonly group: readonly string[]; readonly message: string };
}

export const IMPORT_X: Required<Pick<Linter.Config, "plugins" | "settings">>;

export function subsets<Item>(items: readonly Item[]): Item[][];

export function allOf(globLists: readonly (readonly string[])[]): (string | string[])[];

export function boundaryConfigs(
  sourceFiles: readonly string[],
  boundaries: readonly Boundary[],
): Linter.Config[];
