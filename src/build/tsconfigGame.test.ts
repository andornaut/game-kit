import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ts from "typescript";
import { afterAll, describe, expect, it } from "vitest";

const PRESET = join(import.meta.dirname, "tsconfig.game.json");

// A game's repository whose tsconfig extends the preset through the installed package's export
// and keeps only its types and include list.
const game = mkdtempSync(join(tmpdir(), "kit-tsconfig-"));
afterAll(() => rmSync(game, { force: true, recursive: true }));

function parsed(): ts.ParsedCommandLine {
  const kit = join(game, "node_modules/@andornaut/game-kit");
  mkdirSync(join(kit, "dist/build"), { recursive: true });
  mkdirSync(join(game, "src"), { recursive: true });
  copyFileSync(PRESET, join(kit, "dist/build/tsconfig.game.json"));
  writeFileSync(
    join(kit, "package.json"),
    JSON.stringify({
      exports: { "./build/tsconfig.game.json": "./dist/build/tsconfig.game.json" },
      name: "@andornaut/game-kit",
      type: "module",
    }),
  );
  writeFileSync(join(game, "src/main.ts"), "export {};\n");
  writeFileSync(
    join(game, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { types: [] },
      extends: "@andornaut/game-kit/build/tsconfig.game.json",
      include: ["src"],
    }),
  );
  const config = ts.getParsedCommandLineOfConfigFile(join(game, "tsconfig.json"), undefined, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"));
    },
  });
  if (config === undefined) {
    throw new Error("the game's tsconfig did not parse");
  }
  return config;
}

describe("tsconfig.game.json", () => {
  it("resolves through the package export and leaves types and files to the game", () => {
    const { errors, fileNames, options } = parsed();
    expect(errors).toEqual([]);
    expect(fileNames).toEqual([join(game, "src/main.ts")]);
    expect(options).toMatchObject({
      allowImportingTsExtensions: true,
      erasableSyntaxOnly: true,
      exactOptionalPropertyTypes: true,
      lib: ["lib.es2023.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      noEmit: true,
      noUncheckedIndexedAccess: true,
      noUnusedLocals: true,
      noUnusedParameters: true,
      strict: true,
      target: ts.ScriptTarget.ES2023,
      types: [],
      verbatimModuleSyntax: true,
    });
  });
});
