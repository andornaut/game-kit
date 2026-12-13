// The build output, reduced to what the precache walk reads. Vite records the CSS and assets a
// chunk imports under viteMetadata. A stylesheet asset's (.css) source names further files by
// root-relative url() values.
export interface BundleFile {
  dynamicImports?: readonly string[];
  imports?: readonly string[];
  source?: string | Uint8Array;
  type: "asset" | "chunk";
  viteMetadata?: { importedAssets: ReadonlySet<string>; importedCss: ReadonlySet<string> };
}

// A root-relative URL as a src or href attribute's double- or single-quoted value, or as a CSS
// url()'s quoted or unquoted value.
const ROOT_RELATIVE_URL = new RegExp(
  [
    String.raw`\s(?:href|src)\s*=\s*(?:"(\/[^"/][^"]*)"|'(\/[^'/][^']*)')`,
    String.raw`\burl\(\s*(?:"(\/[^"/][^"]*)"|'(\/[^'/][^']*)'|(\/[^\s"'()/][^\s"'()]*))\s*\)`,
  ].join("|"),
  "gi",
);

// Root-relative URLs in a built page or stylesheet: src and href attribute values in double or
// single quotes, and CSS url() values, in text order without repeats. Protocol-relative URLs
// (//host/...) are another origin and are left out.
export function rootRelativeUrls(text: string): string[] {
  const urls = Array.from(
    text.matchAll(ROOT_RELATIVE_URL),
    (match) => match.slice(1).find((url) => url !== undefined) ?? "",
  );
  return [...new Set(urls)];
}

// A build output file as bundleRoots reads it: a chunk, which may be an entry, or an asset with
// its source. A Rollup or Vite output bundle's files fit as they are.
interface BundleOutputFile extends BundleFile {
  isEntry?: boolean;
}

// The roots of the bundle files a built site loads before any dynamic import runs: every entry
// chunk, every HTML page, and each bundle file a page names by a root-relative URL
// (rootRelativeUrls, without its query or fragment), sorted. A URL the bundle does not hold, such
// as a route or a public file copied later, is left out. staticBundleDependencies from these roots
// adds what the entries import and the url() files of each stylesheet a page links or a
// statically reached chunk imports; a stylesheet only a dynamic import reaches is deferred with
// its url() files (dynamicOnlyBundleFiles).
export function bundleRoots(
  decode: (bytes: Uint8Array) => string,
  bundle: Readonly<Record<string, BundleOutputFile>>,
): string[] {
  const roots = new Set<string>();
  for (const [fileName, file] of Object.entries(bundle)) {
    if (file.type === "chunk") {
      if (file.isEntry === true) {
        roots.add(fileName);
      }
      continue;
    }
    if (!fileName.endsWith(".html")) {
      continue;
    }
    roots.add(fileName);
    const { source = "" } = file;
    const text = typeof source === "string" ? source : decode(source);
    for (const url of rootRelativeUrls(text)) {
      const linked = url.slice(1).split(/[?#]/, 1)[0] ?? "";
      if (Object.hasOwn(bundle, linked)) {
        roots.add(linked);
      }
    }
  }
  return [...roots].sort();
}

// Bytes decoded as UTF-8 without TextDecoder, which pure modules lack. Invalid UTF-8 decodes one
// character per byte, which keeps every ASCII URL intact.
function utf8Text(bytes: Uint8Array): string {
  let encoded = "";
  let latin1 = "";
  for (const byte of bytes) {
    encoded += `%${byte.toString(16).padStart(2, "0")}`;
    latin1 += String.fromCharCode(byte);
  }
  try {
    return decodeURIComponent(encoded);
  } catch {
    return latin1;
  }
}

// The files a stylesheet asset names by a root-relative URL (rootRelativeUrls), without query or
// fragment. Any other file links none.
function stylesheetLinks(fileName: string, file: BundleFile): string[] {
  if (file.type !== "asset" || !fileName.endsWith(".css") || file.source === undefined) {
    return [];
  }
  const { source } = file;
  const text = typeof source === "string" ? source : utf8Text(source);
  return rootRelativeUrls(text).map((url) => url.slice(1).split(/[?#]/, 1)[0] ?? "");
}

function dependencyClosure(
  dynamic: boolean,
  bundle: Readonly<Record<string, BundleFile>>,
  entryFileNames: readonly string[],
): string[] {
  const found = new Set<string>();
  const pending = [...entryFileNames];
  while (pending.length > 0) {
    const fileName = pending.pop() ?? "";
    const file = Object.hasOwn(bundle, fileName) ? bundle[fileName] : undefined;
    if (file === undefined || found.has(fileName)) {
      continue;
    }
    found.add(fileName);
    pending.push(
      ...(file.imports ?? []),
      ...(dynamic ? (file.dynamicImports ?? []) : []),
      ...(file.viteMetadata?.importedCss ?? []),
      ...(file.viteMetadata?.importedAssets ?? []),
      ...stylesheetLinks(fileName, file),
    );
  }
  return [...found].sort();
}

// Every bundle file the given entry files load, directly or through imports, including the
// entries themselves: static and dynamic imports, imported CSS, imported assets and the files a
// stylesheet's url() values name. File names are relative to the output directory, as in the
// bundle.
export function bundleDependencies(
  bundle: Readonly<Record<string, BundleFile>>,
  entryFileNames: readonly string[],
): string[] {
  return dependencyClosure(true, bundle, entryFileNames);
}

// bundleDependencies without dynamic imports: the entries and what they load through static
// imports, imported CSS, imported assets and stylesheet url() values. A file reached only through
// a dynamic import is left out, and so are the url() files of a stylesheet reached only that way.
// Reads the bundle without changing it.
export function staticBundleDependencies(
  bundle: Readonly<Record<string, BundleFile>>,
  entryFileNames: readonly string[],
): string[] {
  return dependencyClosure(false, bundle, entryFileNames);
}

// The bundle files the roots reach only through a dynamic import: bundleDependencies less
// the raw static closure already walked for these roots, sorted. A stylesheet a lazy chunk
// imports is deferred with the files its url() values name, unless a static path also reaches them.
export function dynamicOnlyBundleFiles(
  direct: ReadonlySet<string>,
  bundle: Readonly<Record<string, BundleFile>>,
  rootFileNames: readonly string[],
): string[] {
  return bundleDependencies(bundle, rootFileNames).filter((fileName) => !direct.has(fileName));
}
