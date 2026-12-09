import {
  type CachePolicy,
  isHashedAssetUrl,
  validateVerifiedJsonBodies,
  verifiedJsonAliasCachePrefix,
  type VerifiedJsonBody,
} from "../web/pwa/index.ts";

// The build output, reduced to what the precache walk reads. Vite records the CSS and assets a
// chunk imports under viteMetadata.
export interface BundleFile {
  dynamicImports?: readonly string[];
  imports?: readonly string[];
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

// A root-relative URL opening a quoted string or a CSS url(), up to its query or fragment.
const QUOTED_ROOT_RELATIVE_URL = /["'`(](\/[\w-][^"'`()\s?#]*)/g;

// Root-relative URLs opening any quoted string or url() in a text, such as a script's string
// literals, in text order without repeats. Broader than rootRelativeUrls, so it also finds a
// value that names no file, such as a route.
export function quotedRootRelativeUrls(text: string): string[] {
  const urls = Array.from(text.matchAll(QUOTED_ROOT_RELATIVE_URL), (match) => match[1] ?? "");
  return [...new Set(urls)];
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
    );
  }
  return [...found].sort();
}

// Every bundle file the given entry files load, directly or through imports, including the
// entries themselves. File names are relative to the output directory, as in the bundle.
export function bundleDependencies(
  bundle: Readonly<Record<string, BundleFile>>,
  entryFileNames: readonly string[],
): string[] {
  return dependencyClosure(true, bundle, entryFileNames);
}

// bundleDependencies without dynamic imports: the entries and what they load through static
// imports, imported CSS and imported assets. A file reached only through a dynamic import is left
// out. Reads the bundle without changing it.
export function staticBundleDependencies(
  bundle: Readonly<Record<string, BundleFile>>,
  entryFileNames: readonly string[],
): string[] {
  return dependencyClosure(false, bundle, entryFileNames);
}

// The bundle files the roots reach only through a dynamic import: bundleDependencies less
// staticBundleDependencies, sorted. With build/precachePlugin's bundleRoots, these are the files a
// site loads only once a script imports them lazily, such as a game loaded after its install.
export function deferredBundleFiles(
  bundle: Readonly<Record<string, BundleFile>>,
  rootFileNames: readonly string[],
): string[] {
  const direct = new Set(staticBundleDependencies(bundle, rootFileNames));
  return bundleDependencies(bundle, rootFileNames).filter((fileName) => !direct.has(fileName));
}

// The icons a web app manifest names.
export function webManifestIconUrls(manifestJson: unknown): string[] {
  const icons = (manifestJson as { icons?: unknown } | null)?.icons;
  if (!Array.isArray(icons)) {
    return [];
  }
  return icons
    .map((icon: unknown) => (icon as { src?: unknown } | null)?.src)
    .filter((src): src is string => typeof src === "string" && src.startsWith("/"));
}

// The text a version hash is computed over: each URL with its content hash, in URL order.
// Legacy hashed assets need no content hash because their name changes with their content.
// Optional byte sizes must cover exactly those URLs and become part of the version fingerprint.
export function precacheFingerprint(
  policy: CachePolicy,
  contentHashes: ReadonlyMap<string, string>,
  byteSizes?: ReadonlyMap<string, number>,
  verifiedJsonBodies?: readonly VerifiedJsonBody[],
): string {
  if (byteSizes !== undefined && byteSizes.size !== contentHashes.size) {
    throw new RangeError("Precache byte sizes must cover exactly the listed URLs");
  }
  const urls = [...contentHashes.keys()].sort();
  const files = urls
    .map((url) => {
      const hash = isHashedAssetUrl(policy, url) ? "" : (contentHashes.get(url) ?? "");
      const entry = `${url} ${hash}`;
      if (byteSizes === undefined) {
        return entry;
      }
      const size = byteSizes.get(url);
      if (size === undefined || !Number.isSafeInteger(size) || size < 0) {
        throw new RangeError(`Precache byte size for ${url} must be a nonnegative safe integer`);
      }
      return `${entry} ${size}`;
    })
    .join("\n");
  if (verifiedJsonBodies?.some((family) => family.responseProfile !== undefined)) {
    verifiedJsonAliasCachePrefix(policy);
  }
  return verifiedJsonBodies === undefined
    ? files
    : `${files}\n${JSON.stringify({
        verifiedJsonBodies: validateVerifiedJsonBodies(
          {
            urls,
            ...(byteSizes === undefined ? {} : { byteSizes: Object.fromEntries(byteSizes) }),
          },
          verifiedJsonBodies,
        ),
      })}`;
}
