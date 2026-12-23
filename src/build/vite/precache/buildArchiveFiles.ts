// Archive layout and deterministic gzip for grouped build output and the public group encoder.
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

import {
  type BuildArchiveFile,
  type BuildArchiveIdentity,
  encodeBuildArchiveIndex,
} from "../../../web/pwa/archive/index.ts";
import {
  BUILD_ARCHIVE_PART_BYTES,
  type BuildArchiveReference,
  type BuildGroupReference,
  GROUP_ARCHIVE_IDENTITY,
  urlExtension,
} from "../../../web/pwa/index.ts";

export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

// One gzip member at level 9 with a zero timestamp and the portable "unknown" OS byte, so the same
// input and zlib always yield the same bytes.
export function deterministicGzip(bytes: Uint8Array): Buffer {
  const source = gzipSync(bytes, { level: 9 });
  source[9] = 255;
  return source;
}

const ARCHIVE_CONTENT_TYPES = new Map([
  ["avif", "image/avif"],
  ["bin", "application/octet-stream"],
  ["css", "text/css; charset=utf-8"],
  ["fnt", "text/xml; charset=utf-8"],
  ["gif", "image/gif"],
  ["htm", "text/html; charset=utf-8"],
  ["html", "text/html; charset=utf-8"],
  ["ico", "image/vnd.microsoft.icon"],
  ["jpeg", "image/jpeg"],
  ["jpg", "image/jpeg"],
  ["js", "text/javascript; charset=utf-8"],
  ["json", "application/json"],
  ["m4a", "audio/mp4"],
  ["mjs", "text/javascript; charset=utf-8"],
  ["mp3", "audio/mpeg"],
  ["ogg", "audio/ogg"],
  ["otf", "font/otf"],
  ["png", "image/png"],
  ["svg", "image/svg+xml"],
  ["ttf", "font/ttf"],
  ["txt", "text/plain; charset=utf-8"],
  ["wasm", "application/wasm"],
  ["wav", "audio/wav"],
  ["webmanifest", "application/manifest+json"],
  ["webp", "image/webp"],
  ["woff", "font/woff"],
  ["woff2", "font/woff2"],
]);

function archiveContentType(url: string): string {
  // Cache keys ending in / are the canonical URLs for index.html files.
  const path = url.toLowerCase();
  const extension = path.endsWith("/") ? "html" : urlExtension(path);
  const contentType = ARCHIVE_CONTENT_TYPES.get(extension ?? "");
  if (contentType === undefined) {
    throw new TypeError(`Unknown build archive content type for ${url}`);
  }
  return contentType;
}

function archiveFiles(
  identity: BuildArchiveIdentity,
  listed: ReadonlyMap<string, Uint8Array>,
  urls: readonly string[],
): { archive: BuildArchiveReference; bytes: Uint8Array; files: readonly BuildArchiveFile[] } {
  const files = urls.map((url): BuildArchiveFile => [
    url,
    listed.get(url)!.byteLength,
    archiveContentType(url),
  ]);
  const prefix = encodeBuildArchiveIndex({
    ...identity,
    files,
  });
  const bodies = urls.map((url) => listed.get(url)!);
  const byteSize = bodies.reduce((size, bytes) => size + bytes.byteLength, prefix.byteLength);
  if (byteSize > BUILD_ARCHIVE_PART_BYTES) {
    throw new RangeError(
      `archive exceeds ${BUILD_ARCHIVE_PART_BYTES} bytes including its index. Split the group`,
    );
  }
  const bytes = new Uint8Array(byteSize);
  let offset = 0;
  for (const body of [prefix, ...bodies]) {
    bytes.set(body, offset);
    offset += body.byteLength;
  }
  return { archive: { byteSize, schema: 1, sha256: sha256Hex(bytes) }, bytes, files };
}

const GROUP_ID = { buildId: GROUP_ARCHIVE_IDENTITY, version: GROUP_ARCHIVE_IDENTITY };

// A group's decoded bytes identify its gzip transport.
export function archiveGroup(
  context: { readonly soundFormat: string | undefined },
  listed: ReadonlyMap<string, Uint8Array>,
  sortedUrls: readonly string[],
): {
  archive: BuildGroupReference;
  decoded: Uint8Array;
  encoded: Uint8Array;
  files: readonly BuildArchiveFile[];
} {
  const { soundFormat } = context;
  if (soundFormat === "") {
    throw new RangeError("A group sound format must not be empty");
  }
  const { archive, bytes: decoded, files } = archiveFiles(GROUP_ID, listed, sortedUrls);
  const encoded = deterministicGzip(decoded);
  if (encoded.byteLength > BUILD_ARCHIVE_PART_BYTES) {
    throw new RangeError(
      `compressed archive exceeds ${BUILD_ARCHIVE_PART_BYTES} bytes. Split the group`,
    );
  }
  return {
    archive: {
      ...archive,
      encodedByteSize: encoded.byteLength,
      encoding: "gzip",
      ...(soundFormat === undefined ? {} : { soundFormat }),
    },
    decoded,
    encoded,
    files,
  };
}
