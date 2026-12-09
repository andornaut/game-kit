// Flat-config pieces for import boundaries, shared by the games' and the kit's eslint.config.mjs.
// Plain JavaScript, since ESLint loads its config through Node, which strips no types under
// node_modules. Needs the optional peer eslint-plugin-import-x.
// WORKAROUND: https://github.com/un-ts/eslint-plugin-import-x/issues/569
import { createNodeResolver } from "eslint-plugin-import-x/node-resolver";
import extensions from "eslint-plugin-import-x/rules/extensions";
import noCycle from "eslint-plugin-import-x/rules/no-cycle";
import noRestrictedPaths from "eslint-plugin-import-x/rules/no-restricted-paths";

// The import-x plugin and resolver, to spread into every config that uses an import-x rule: ESLint
// refuses two different objects under one plugin name for the same file, so one object serves all.
export const IMPORT_X = {
  plugins: {
    "import-x": {
      rules: { extensions, "no-cycle": noCycle, "no-restricted-paths": noRestrictedPaths },
    },
  },
  settings: {
    "import-x/extensions": [".ts"],
    // A .js specifier names its .ts source, as TypeScript emits it, so it resolves either way.
    "import-x/resolver-next": [
      createNodeResolver({ extensionAlias: { ".js": [".ts", ".js"] }, extensions: [".ts", ".js"] }),
    ],
  },
};

// Every way to pick some of the items, the empty pick included.
export function subsets(items) {
  return items.reduce((picks, item) => [...picks, ...picks.map((pick) => [...pick, item])], [[]]);
}

// A files entry that matches only what matches one glob from each list: within a list the globs
// are alternatives, and a nested files array requires all of its globs. An empty list matches
// nothing, so neither does the entry.
export function allOf(globLists) {
  return globLists
    .reduce(
      (combos, globs) => combos.flatMap((combo) => globs.map((glob) => [...combo, glob])),
      [[]],
    )
    .map((combo) => (combo.length === 1 ? combo[0] : combo));
}

// The no-restricted-imports configs for boundaries over sourceFiles. Each boundary is
// { except, forbid }: the files outside the except globs may not import what the forbid pattern
// ({ group, message }) names. A later no-restricted-imports replaces an earlier one rather than
// adding to it, so the configs partition the files: one config per set of boundaries that binds
// a file, listing the patterns of every boundary in the set. A set no file can be exempt from,
// as with an empty except list, gets no config.
export function boundaryConfigs(sourceFiles, boundaries) {
  return subsets(boundaries)
    .filter((binding) => binding.length > 0)
    .flatMap((binding) => {
      const exempt = boundaries.filter((boundary) => !binding.includes(boundary));
      const files = allOf([sourceFiles, ...exempt.map(({ except }) => except)]);
      const ignores = binding.flatMap(({ except }) => except);
      return files.length === 0
        ? []
        : [
            {
              files,
              ...(ignores.length === 0 ? {} : { ignores }),
              rules: {
                "no-restricted-imports": [
                  "error",
                  { patterns: binding.map(({ forbid }) => forbid) },
                ],
              },
            },
          ];
    });
}
