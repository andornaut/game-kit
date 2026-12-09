import { readFile } from "node:fs/promises";

import type { Plugin } from "vite";

// The token every game's manifest holds as its description, which the home page's description
// replaces.
export const DEFAULT_WEB_MANIFEST_TOKEN = '"%HOME_DESCRIPTION%"';

export interface WebManifestPluginOptions {
  // The quoted JSON string literal the manifest holds in place of the value, quotes included.
  // DEFAULT_WEB_MANIFEST_TOKEN when unset.
  readonly token?: string;
  // The text written in the token's place, as a JSON string.
  readonly value: string;
  // The web app manifest's URL, as hashedIconsPlugin names it. "/manifest.webmanifest" when
  // unset.
  readonly webManifest?: string;
}

// The manifest text with its one token replaced by value as a JSON string. Throws unless the
// token occurs exactly once.
function webManifestText(
  { token, value, webManifest }: Required<WebManifestPluginOptions>,
  json: string,
): string {
  const parts = json.split(token);
  if (parts.length !== 2) {
    const count = parts.length === 1 ? "no" : String(parts.length - 1);
    throw new Error(`${webManifest} has ${count} ${token} placeholders instead of one`);
  }
  return parts.join(JSON.stringify(value));
}

const isJsonString = (text: string): boolean => {
  try {
    return typeof JSON.parse(text) === "string";
  } catch {
    return false;
  }
};

// Writes a value into the web app manifest in place of its token: from the public directory in
// dev, and in the build output. In a build it rewrites the manifest hashedIconsPlugin emits and
// runs before precachePlugin reads it, so list it after hashedIconsPlugin and before
// precachePlugin. A manifest without exactly one token fails the build and the dev request.
export function webManifestPlugin({
  token = DEFAULT_WEB_MANIFEST_TOKEN,
  value,
  webManifest = "/manifest.webmanifest",
}: WebManifestPluginOptions): Plugin {
  if (!isJsonString(token)) {
    throw new TypeError(`web manifest: token ${token} must be a quoted JSON string`);
  }
  const options = { token, value, webManifest };
  const fileName = webManifest.slice(1);
  return {
    configureServer(server) {
      server.middlewares.use(webManifest, (_request, response, next) => {
        readFile(`${server.config.publicDir}/${fileName}`, "utf8").then(
          (json) => {
            let text: string;
            try {
              text = webManifestText(options, json);
            } catch (error) {
              next(error);
              return;
            }
            response.setHeader("Content-Type", "application/manifest+json");
            response.end(text);
          },
          () => next(),
        );
      });
    },
    enforce: "post",
    generateBundle(_options, bundle) {
      const file = bundle[fileName];
      if (file?.type !== "asset") {
        this.error(`web manifest: ${webManifest} is not in the build output`);
      }
      const { source } = file;
      try {
        file.source = webManifestText(
          options,
          typeof source === "string" ? source : new TextDecoder().decode(source),
        );
      } catch (error) {
        this.error(`web manifest: ${(error as Error).message}`);
      }
    },
    name: "game-kit-web-manifest",
  };
}
