import { type Plugin, runnerImport, type ViteDevServer } from "vite";

import { contentHash } from "./contentHash.ts";

// Stylesheets a game computes in TypeScript at build time and serves as files, so a CSP of
// style-src 'self' holds. Three plugins share this module, one per delivery route:
// generatedStylesheetModulePlugin serves a virtual CSS module the game imports,
// generatedStylesheetTransformPlugin fills a stylesheet the page links with values from a module,
// and generatedStylesheetLinkPlugin emits a fixed stylesheet and links it from the page's head.

export interface GeneratedStylesheetSourceOptions {
  // The named export the source module provides.
  readonly exportName: string;
  // The TypeScript module evaluated in a module runner of its own, as an absolute path.
  readonly source: string;
  // Loads every .css import among the source's dependencies as an empty module during evaluation,
  // since Vite's CSS transform needs state only its build start sets. `?raw` imports keep their
  // text. Off when unset.
  readonly stubStylesheetImports?: boolean;
}

export interface GeneratedStylesheetModuleOptions extends GeneratedStylesheetSourceOptions {
  // The virtual module id the game imports, ending in .css so Vite's CSS pipeline takes it, e.g.
  // "virtual:game-ui.css".
  readonly id: string;
}

export interface GeneratedStylesheetTransformOptions extends GeneratedStylesheetSourceOptions {
  // Each var(--<prefix>-<name>) in the stylesheet is replaced by the export's value for name.
  readonly prefix: string;
  // The stylesheet the page links, as an absolute path.
  readonly stylesheet: string;
}

export interface GeneratedStylesheetLinkOptions {
  // The stylesheet's text, computed once when the Vite config loads.
  readonly css: string;
  // Text a page holds when it needs the stylesheet, e.g. "%GAME_LOADING%".
  readonly marker: string;
  // The file name's stem: the build writes <assetsDir>/<name>-<hash>.css.
  readonly name: string;
}

const STUB_ID = "\0game-kit-runner-stylesheet.js";
const runnerStylesheetStub: Plugin = {
  enforce: "pre",
  load: {
    filter: { id: /^\0game-kit-runner-stylesheet\.js$/u },
    handler: () => "export {};",
  },
  name: "game-kit-runner-stylesheet",
  resolveId: {
    filter: { id: /\.css$/u },
    handler: () => STUB_ID,
  },
};

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

// A source module evaluated afresh in a module runner, and the files that evaluation read: the
// source and runnerImport's dependencies, which leave the source out.
async function evaluateSource(
  { exportName, source, stubStylesheetImports = false }: GeneratedStylesheetSourceOptions,
  plugin: string,
): Promise<{ dependencies: readonly string[]; value: unknown }> {
  const { dependencies, module } = await runnerImport<Record<string, unknown>>(source, {
    configFile: false,
    ...(stubStylesheetImports ? { plugins: [runnerStylesheetStub] } : {}),
  });
  if (!(exportName in module)) {
    throw new Error(`${plugin}: ${source} has no export ${exportName}`);
  }
  return { dependencies: [...new Set([source, ...dependencies])], value: module[exportName] };
}

// Reloads the modules ids() names in every server environment when a file sources() holds
// changes.
function reloadOnChange(
  sources: () => ReadonlySet<string>,
  ids: () => Iterable<string>,
  server: ViteDevServer,
): void {
  server.watcher.on("all", (_event, file) => {
    if (!sources().has(file)) {
      return;
    }
    for (const environment of Object.values(server.environments)) {
      for (const id of ids()) {
        const module = environment.moduleGraph.getModuleById(id);
        if (module !== undefined) {
          void environment.reloadModule(module);
        }
      }
    }
  });
}

// Serves options.id: the source module's string export, evaluated on each load. A build bundles
// it into the importing chunk's CSS file. Each file the evaluation read is a watch file, and on
// the dev server a change to one reloads the module in every environment.
export function generatedStylesheetModulePlugin(options: GeneratedStylesheetModuleOptions): Plugin {
  const { exportName, id, source } = options;
  const name = `game-kit-generated-stylesheet:${id}`;
  if (!id.endsWith(".css")) {
    throw new TypeError(`${name}: the id must end in .css`);
  }
  const resolvedId = `\0${id}`;
  let sources = new Set<string>();
  return {
    configureServer(server) {
      reloadOnChange(
        () => sources,
        () => [resolvedId],
        server,
      );
    },
    load: {
      filter: { id: new RegExp(`^${escapeRegExp(resolvedId)}$`, "u") },
      async handler() {
        const { dependencies, value } = await evaluateSource(options, name);
        sources = new Set(dependencies);
        for (const file of dependencies) {
          this.addWatchFile(file);
        }
        if (typeof value !== "string") {
          this.error(`${name}: ${exportName} in ${source} is not a string`);
        }
        return value;
      },
    },
    name,
    resolveId: {
      filter: { id: new RegExp(`^${escapeRegExp(id)}$`, "u") },
      handler: () => resolvedId,
    },
  };
}

// Replaces each var(--<prefix>-<name>) in options.stylesheet with the value the source module's
// record export holds for name, before other transforms. Each file the evaluation read is a
// watch file, and on the dev server a change to one reloads the stylesheet in every environment.
export function generatedStylesheetTransformPlugin(
  options: GeneratedStylesheetTransformOptions,
): Plugin {
  const { exportName, prefix, source, stylesheet } = options;
  const name = `game-kit-generated-stylesheet:${stylesheet}`;
  const base = stylesheet.slice(stylesheet.lastIndexOf("/") + 1);
  // The module ids the stylesheet was transformed under, with any query.
  const ids = new Set<string>();
  let sources = new Set<string>();
  return {
    configureServer(server) {
      reloadOnChange(
        () => sources,
        () => ids,
        server,
      );
    },
    name,
    transform: {
      filter: { id: new RegExp(`/${escapeRegExp(base)}(?:\\?|$)`, "u") },
      async handler(code, id) {
        if (id.split("?", 1)[0] !== stylesheet) {
          return null;
        }
        const { dependencies, value } = await evaluateSource(options, name);
        sources = new Set(dependencies);
        for (const file of dependencies) {
          this.addWatchFile(file);
        }
        ids.add(id);
        if (typeof value !== "object" || value === null) {
          this.error(`${name}: ${exportName} in ${source} is not a record`);
        }
        let css = code;
        for (const [key, text] of Object.entries(value)) {
          if (typeof text !== "string") {
            this.error(`${name}: ${exportName}.${key} in ${source} is not a string`);
          }
          css = css.replaceAll(`var(--${prefix}-${key})`, text);
        }
        return css;
      },
      order: "pre",
    },
  };
}

// Writes options.css to <assetsDir>/<name>-<hash>.css in a build, serves the same text at that
// path on the dev server, and links it before </head> on every page that holds options.marker,
// after Vite's own HTML transforms. List it before any plugin that replaces the marker. A page
// with the marker and no </head> fails.
export function generatedStylesheetLinkPlugin({
  css,
  marker,
  name: stem,
}: GeneratedStylesheetLinkOptions): Plugin {
  const name = `game-kit-generated-stylesheet:${stem}`;
  const hash = contentHash(new TextEncoder().encode(css));
  let fileName = `assets/${stem}-${hash}.css`;
  return {
    configResolved(config) {
      fileName = `${config.build.assetsDir}/${stem}-${hash}.css`;
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split("?", 1)[0] !== `/${fileName}`) {
          next();
          return;
        }
        response.setHeader("Content-Type", "text/css");
        response.end(css);
      });
    },
    generateBundle() {
      this.emitFile({ fileName, source: css, type: "asset" });
    },
    name,
    transformIndexHtml: {
      handler(html, { path }) {
        if (!html.includes(marker)) {
          return html;
        }
        if (!html.includes("</head>")) {
          throw new Error(`${name}: ${path} holds ${marker} but has no </head>`);
        }
        return html.replace("</head>", `<link rel="stylesheet" href="/${fileName}" /></head>`);
      },
      order: "post",
    },
  };
}
