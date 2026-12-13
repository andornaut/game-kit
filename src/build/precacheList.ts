import { isNonnegativeSafeInteger } from "../json.ts";
import {
  type CachePolicy,
  isHashedAssetUrl,
  validateVerifiedJsonBodies,
  verifiedJsonAliasCachePrefix,
  type VerifiedJsonBody,
} from "../web/pwa/index.ts";

export { bundleDependencies, type BundleFile, rootRelativeUrls } from "./precacheGraph.ts";

// A root-relative URL opening a quoted string or a CSS url(), up to its query or fragment.
const QUOTED_ROOT_RELATIVE_URL = /["'`(](\/[\w-][^"'`()\s?#]*)/g;

// Root-relative URLs opening any quoted string or url() in a text, such as a script's string
// literals, in text order without repeats. Broader than rootRelativeUrls, so it also finds a
// value that names no file, such as a route.
export function quotedRootRelativeUrls(text: string): string[] {
  const urls = Array.from(text.matchAll(QUOTED_ROOT_RELATIVE_URL), (match) => match[1] ?? "");
  return [...new Set(urls)];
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
      if (!isNonnegativeSafeInteger(size)) {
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
