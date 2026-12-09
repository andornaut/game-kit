// Content-hashed names for a game's icons (the web app manifest's, the pages' favicons and
// apple-touch-icon), so a redrawn icon gets a new URL and reaches an installed app, whose worker
// serves its precached icons cache-first. The game keeps each source at its plain URL; the build
// (vite/hashedIconsPlugin) writes it again under its hashed name and points the pages and the
// manifest there. The hashed names sit in Vite's assets directory and are formed as Vite forms
// its own, so whatever treats Vite's hashed output as never changing (a year's caching, the
// worker's cache-first rule, the check that every name there carries a hash) covers them too.

// An icon's hashed URL: its path under assetsDir, with a dash and hash before its extension,
// e.g. /icons/icon-192.png with hash Ab12Cd34 is /assets/icons/icon-192-Ab12Cd34.png.
export function hashedIconUrl(assetsDir: string, url: string, hash: string): string {
  const dot = url.lastIndexOf(".");
  const slash = url.lastIndexOf("/");
  const [stem, extension] = dot > slash ? [url.slice(0, dot), url.slice(dot)] : [url, ""];
  return `/${assetsDir}${stem}-${hash}${extension}`;
}

// The rel tokens of a link that names a page icon.
const ICON_RELS = new Set(["apple-touch-icon", "apple-touch-icon-precomposed", "icon"]);
const LINK_TAG = /<link\b[^>]*>/gi;
// An attribute in a tag: its name, then a double-quoted, single-quoted or unquoted value.
const ATTRIBUTE = /\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

// The icons a page links: the href of each <link> whose rel holds icon, apple-touch-icon or
// apple-touch-icon-precomposed, in document order without repeats.
export function pageIconUrls(html: string): string[] {
  const urls = Array.from(html.matchAll(LINK_TAG), ([tag]) => {
    const attributes = new Map<string, string>();
    for (const [, name = "", ...values] of tag.matchAll(ATTRIBUTE)) {
      // A repeated attribute keeps its first value, as browsers read it.
      if (!attributes.has(name.toLowerCase())) {
        attributes.set(name.toLowerCase(), values.find((value) => value !== undefined) ?? "");
      }
    }
    const rels = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/);
    return rels.some((rel) => ICON_RELS.has(rel)) ? attributes.get("href") : undefined;
  });
  return [...new Set(urls.filter((url) => url !== undefined))];
}

export interface HashedIcons {
  // Each icon's file under its hashed URL.
  readonly files: ReadonlyMap<string, Uint8Array>;
  // The icons no text names, which a game lists by mistake.
  readonly unreferenced: readonly string[];
  // Each text with every quoted icon URL replaced by its hashed URL.
  readonly texts: ReadonlyMap<string, string>;
}

// Hashes each icon (its plain URL and bytes) with hash, names it under assetsDir
// (hashedIconUrl), and rewrites every double-quoted occurrence of its plain URL in texts (HTML
// attributes and the manifest's JSON alike) to its hashed URL. Texts are keyed by any name, such
// as their file name.
export function hashIcons(
  hash: (bytes: Uint8Array) => string,
  assetsDir: string,
  icons: ReadonlyMap<string, Uint8Array>,
  texts: ReadonlyMap<string, string>,
): HashedIcons {
  const renamed = new Map(
    [...icons].map(([url, bytes]) => [url, hashedIconUrl(assetsDir, url, hash(bytes))]),
  );
  const rewritten = new Map(
    [...texts].map(([name, text]) => [
      name,
      [...renamed].reduce((out, [url, hashed]) => out.replaceAll(`"${url}"`, `"${hashed}"`), text),
    ]),
  );
  return {
    files: new Map([...icons].map(([url, bytes]) => [renamed.get(url) ?? url, bytes])),
    texts: rewritten,
    unreferenced: [...icons.keys()].filter(
      (url) => ![...texts.values()].some((text) => text.includes(`"${url}"`)),
    ),
  };
}
