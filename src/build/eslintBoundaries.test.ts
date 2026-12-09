import { describe, expect, it } from "vitest";

import { allOf, type Boundary, boundaryConfigs, IMPORT_X, subsets } from "./eslintBoundaries.mjs";

describe("subsets", () => {
  it("picks every combination in order, the empty one first", () => {
    expect(subsets(["a", "b", "c"])).toEqual([
      [],
      ["a"],
      ["b"],
      ["a", "b"],
      ["c"],
      ["a", "c"],
      ["b", "c"],
      ["a", "b", "c"],
    ]);
  });
});

describe("allOf", () => {
  it.each<[string, string[][], (string | string[])[]]>([
    ["one list as its globs", [["a", "b"]], ["a", "b"]],
    [
      "one glob from each list",
      [["src"], ["x", "y"]],
      [
        ["src", "x"],
        ["src", "y"],
      ],
    ],
    ["nothing for an empty list", [["src"], []], []],
  ])("matches %s", (_, globLists, files) => {
    expect(allOf(globLists)).toEqual(files);
  });
});

describe("boundaryConfigs", () => {
  const phaser: Boundary = {
    except: ["src/phaser/**"],
    forbid: { group: ["phaser"], message: "P" },
  };
  const testing: Boundary = {
    except: ["src/**/*.test.ts"],
    forbid: { group: ["**/testing"], message: "T" },
  };
  const everywhere: Boundary = { except: [], forbid: { group: ["@x/*"], message: "X" } };
  const patterns = (...boundaries: Boundary[]) => ({
    "no-restricted-imports": ["error", { patterns: boundaries.map(({ forbid }) => forbid) }],
  });

  it("gives each set of binding boundaries one config over the files they bind", () => {
    expect(boundaryConfigs(["src/**/*.ts"], [phaser, testing])).toEqual([
      {
        files: [["src/**/*.ts", "src/**/*.test.ts"]],
        ignores: ["src/phaser/**"],
        rules: patterns(phaser),
      },
      {
        files: [["src/**/*.ts", "src/phaser/**"]],
        ignores: ["src/**/*.test.ts"],
        rules: patterns(testing),
      },
      {
        files: ["src/**/*.ts"],
        ignores: ["src/phaser/**", "src/**/*.test.ts"],
        rules: patterns(phaser, testing),
      },
    ]);
  });

  it("binds every file to a boundary without exceptions", () => {
    expect(boundaryConfigs(["src/**/*.ts"], [everywhere, phaser])).toEqual([
      { files: [["src/**/*.ts", "src/phaser/**"]], rules: patterns(everywhere) },
      { files: ["src/**/*.ts"], ignores: ["src/phaser/**"], rules: patterns(everywhere, phaser) },
    ]);
  });
});

describe("IMPORT_X", () => {
  it("holds the import-x rules and a resolver for .ts sources", () => {
    expect(Object.keys(IMPORT_X.plugins["import-x"]?.rules ?? {})).toEqual([
      "extensions",
      "no-cycle",
      "no-restricted-paths",
    ]);
    expect(IMPORT_X.settings["import-x/extensions"]).toEqual([".ts"]);
  });
});
