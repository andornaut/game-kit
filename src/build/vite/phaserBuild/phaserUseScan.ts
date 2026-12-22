import ts from "typescript";

// What a game's code may reach that the build's Phaser lacks, by how the code reaches it.
export interface LackingNames {
  // Game object factories and creators, reached as this.add.<name> and this.make.<name>.
  readonly factories: ReadonlySet<string>;
  // Game object classes, reached as GameObjects.<name>.
  readonly gameObjects: ReadonlySet<string>;
  // Values imported from "phaser": namespaces and constants.
  readonly imports: ReadonlySet<string>;
  // Loader file types, reached as load.<name>.
  readonly loaders: ReadonlySet<string>;
  // Scene plugins, reached on scene receivers or in a Phaser game config. `physics` is the
  // name a scene reaches its default physics system by.
  readonly plugins: ReadonlySet<string>;
  // Game systems, reached as <name> on this, a game, a scene or a scene's sys: this.sound,
  // game.sound.
  readonly systems: ReadonlySet<string>;
}

// The text of each block `if (typeof <flag>...) { ... }` opens in text.
export function flagBlocks(flag: string, text: string): string[] {
  return [...text.matchAll(new RegExp(`if \\(typeof ${flag}\\b[^)]*\\)\\s*\\{`, "g"))].map(
    (match) => {
      const open = (match.index ?? 0) + match[0].length;
      let depth = 1;
      let at = open;
      while (at < text.length && depth > 0) {
        depth += text[at] === "{" ? 1 : text[at] === "}" ? -1 : 0;
        at += 1;
      }
      return text.slice(open, at - 1);
    },
  );
}

const SYSTEM_HOLDERS: ReadonlySet<string> = new Set(["game", "scene", "sys"]);
const FACTORY_HOLDERS: ReadonlySet<string> = new Set(["add", "make"]);
const LOADER_HOLDERS: ReadonlySet<string> = new Set(["load"]);
const GAME_OBJECT_HOLDERS: ReadonlySet<string> = new Set(["GameObjects"]);

const isPhaser = (node: ts.Node | undefined): boolean =>
  node !== undefined && ts.isStringLiteral(node) && node.text === "phaser";

// The name an expression ends in: an identifier's, or a property access's last name.
const nameOf = (node: ts.Expression): string =>
  ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : "";

const named = (node: ts.Expression, wanted: ReadonlySet<string>): boolean =>
  wanted.has(nameOf(node));

const typeName = (node: ts.TypeNode | undefined): string =>
  node && ts.isTypeReferenceNode(node)
    ? ts.isIdentifier(node.typeName)
      ? node.typeName.text
      : node.typeName.right.text
    : "";

const extendsOneOf = (types: ReadonlySet<string>, node: ts.ClassLikeDeclaration): boolean =>
  node.heritageClauses?.some(
    (clause) =>
      clause.token === ts.SyntaxKind.ExtendsKeyword &&
      clause.types.some(({ expression }) => named(expression, types)),
  ) ?? false;

// The names a module gives Phaser's Scene and Game.
interface PhaserNames {
  // Game and each name it is imported as.
  readonly gameTypes: ReadonlySet<string>;
  // scene, sys and each parameter, variable and property declared with a scene type.
  readonly sceneReceivers: ReadonlySet<string>;
  // Scene, each name it is imported as and each class that extends one of them.
  readonly sceneTypes: ReadonlySet<string>;
}

// Bounded local receiver recognition, without resolving the game's imports or dependencies.
function phaserNames(source: ts.SourceFile): PhaserNames {
  const sceneTypes = new Set(["Scene"]);
  const gameTypes = new Set(["Game"]);
  const sceneReceivers = new Set(["scene", "sys"]);
  const classes: ts.ClassLikeDeclaration[] = [];
  const declarations: (
    ts.ParameterDeclaration | ts.VariableDeclaration | ts.PropertyDeclaration
  )[] = [];
  const collect = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isPhaser(node.moduleSpecifier)) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          const name = (element.propertyName ?? element.name).text;
          if (name === "Scene") {
            sceneTypes.add(element.name.text);
          }
          if (name === "Game") {
            gameTypes.add(element.name.text);
          }
        }
      }
    }
    if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
      classes.push(node);
    }
    if (ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
      declarations.push(node);
    }
    ts.forEachChild(node, collect);
  };
  collect(source);
  for (let pass = 0; pass < classes.length; pass++) {
    for (const node of classes) {
      if (node.name && extendsOneOf(sceneTypes, node)) {
        sceneTypes.add(node.name.text);
      }
    }
  }
  for (const node of declarations) {
    if (ts.isIdentifier(node.name) && sceneTypes.has(typeName(node.type))) {
      sceneReceivers.add(node.name.text);
    }
  }
  return { gameTypes, sceneReceivers, sceneTypes };
}

// Whether an object literal is a Phaser game config: one passed to a game's constructor, directly
// or through a variable or property the module passes to it, or one typed GameConfig.
function gameConfigTest(
  gameTypes: ReadonlySet<string>,
  source: ts.SourceFile,
): (object: ts.ObjectLiteralExpression) => boolean {
  const gameConfigs = new Set<string>();
  const collectConfigs = (node: ts.Node): void => {
    if (ts.isNewExpression(node) && named(node.expression, gameTypes)) {
      for (const argument of node.arguments ?? []) {
        if (ts.isIdentifier(argument)) {
          gameConfigs.add(argument.text);
        }
      }
    }
    ts.forEachChild(node, collectConfigs);
  };
  collectConfigs(source);
  return (object) => {
    let node: ts.Node = object;
    while (node.parent) {
      const parent = node.parent;
      if (ts.isParenthesizedExpression(parent)) {
        node = parent;
      } else if (ts.isAsExpression(parent) || ts.isSatisfiesExpression(parent)) {
        if (typeName(parent.type) === "GameConfig") {
          return true;
        }
        node = parent;
      } else {
        return (
          (ts.isNewExpression(parent) && named(parent.expression, gameTypes)) ||
          ((ts.isVariableDeclaration(parent) || ts.isPropertyDeclaration(parent)) &&
            (typeName(parent.type) === "GameConfig" ||
              (ts.isIdentifier(parent.name) && gameConfigs.has(parent.name.text))))
        );
      }
    }
    return false;
  };
}

// Each use in a module's text of something names lacks, as the code reaches it: an import from
// "phaser" by its name ("*" for a default, namespace or dynamic import or a re-export, which the
// scan cannot follow), add.<factory> or make.<factory>, a plugin's name, a system's name,
// load.<file type> and GameObjects.<class>.
export function phaserUses(names: LackingNames, text: string): string[] {
  const source = ts.createSourceFile("module.ts", text, ts.ScriptTarget.Latest, true);
  const uses: string[] = [];
  const { gameTypes, sceneReceivers, sceneTypes } = phaserNames(source);
  const gameConfig = gameConfigTest(gameTypes, source);
  const sceneHolder = (node: ts.Expression): boolean => {
    if (ts.isParenthesizedExpression(node)) {
      return sceneHolder(node.expression);
    }
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      return sceneTypes.has(typeName(node.type));
    }
    if (node.kind === ts.SyntaxKind.ThisKeyword) {
      for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
        if (ts.isClassDeclaration(parent) || ts.isClassExpression(parent)) {
          return extendsOneOf(sceneTypes, parent);
        }
      }
      return true;
    }
    return named(node, sceneReceivers);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && isPhaser(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (clause !== undefined && !clause.isTypeOnly) {
        const bindings = clause.namedBindings;
        if (clause.name !== undefined || (bindings && ts.isNamespaceImport(bindings))) {
          uses.push("*");
        }
        if (bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements.filter(({ isTypeOnly }) => !isTypeOnly)) {
            const name = (element.propertyName ?? element.name).text;
            if (names.imports.has(name)) {
              uses.push(name);
            }
          }
        }
      }
    } else if (ts.isExportDeclaration(node) && isPhaser(node.moduleSpecifier)) {
      uses.push("*");
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      isPhaser(node.arguments[0])
    ) {
      uses.push("*");
    } else if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      const holder = node.expression;
      if (names.factories.has(name) && named(holder, FACTORY_HOLDERS)) {
        uses.push(`${nameOf(holder)}.${name}`);
      } else if (names.loaders.has(name) && named(holder, LOADER_HOLDERS)) {
        uses.push(`load.${name}`);
      } else if (names.gameObjects.has(name) && named(holder, GAME_OBJECT_HOLDERS)) {
        uses.push(`GameObjects.${name}`);
      } else if (
        names.systems.has(name) &&
        (holder.kind === ts.SyntaxKind.ThisKeyword || named(holder, SYSTEM_HOLDERS))
      ) {
        uses.push(name);
      } else if (names.plugins.has(name) && sceneHolder(holder)) {
        uses.push(name);
      }
    } else if (
      ts.isPropertyAssignment(node) &&
      ts.isIdentifier(node.name) &&
      names.plugins.has(node.name.text) &&
      ts.isObjectLiteralExpression(node.parent) &&
      gameConfig(node.parent)
    ) {
      uses.push(node.name.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return uses;
}
