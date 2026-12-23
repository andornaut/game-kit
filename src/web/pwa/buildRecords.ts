// Runtime reading of the build pointer, manifests and version records (buildContract), shared by
// the page (dom/storage/buildStore, dom/launch) and the router (dom/routing/serviceWorker), and
// the choice of the sound alternatives a device installs. Each parser checks the fields this kit
// reads and ignores any other, so a pointer, manifest or record that a later kit version wrote
// stays readable.
// buildManifest's validators are the strict build-time checks.
import { asRecord } from "../../json.ts";
import {
  BUILD_ARCHIVE_PART_BYTES,
  type BuildArchiveReference,
  type BuildGroupReference,
  type BuildManifest,
  buildManifestUrl,
  type BuildPointer,
  type InstalledManifest,
  MAX_UPDATE_UNITS,
} from "./buildContract.ts";

const SHA256_HEX = /^[a-f0-9]{64}$/;

// The content type of every record and saved manifest entry.
export const RECORD_CONTENT_TYPE = "application/json; charset=utf-8";

// A version names a cache and a record key, so it is nonempty with no whitespace or slash.
export function isBuildVersion(value: unknown): value is string {
  return typeof value === "string" && value !== "" && !/[\s/]/.test(value);
}

// The body of an active, staged or pin record.
export function versionRecordText(version: string): string {
  if (!isBuildVersion(version)) {
    throw new TypeError(`Invalid build version: ${String(version)}`);
  }
  return JSON.stringify({ version });
}

// The version a parsed record body names, or undefined for a malformed one.
export function parseVersionRecord(value: unknown): string | undefined {
  const version = asRecord(value)?.version;
  return isBuildVersion(version) ? version : undefined;
}

// A group's decoded identity, which the group store records without the transport.
export type BuildGroupIdentity = Omit<BuildGroupReference, "encodedByteSize" | "encoding">;

// A pointer as the group store records it: each group by its decoded identity.
export type RecordedBuildPointer = Omit<BuildPointer, "groups"> & {
  readonly groups?: readonly BuildGroupIdentity[];
};

// Checks a pointer fetched from BUILD_POINTER_URL. Throws TypeError.
export function parseBuildPointer(value: unknown): BuildPointer {
  return parsePointer(value, true) as BuildPointer;
}

// Checks a pointer the group store recorded, whose groups may omit their transport. Throws
// TypeError.
export function parseRecordedBuildPointer(value: unknown): RecordedBuildPointer {
  return parsePointer(value, false);
}

function parsePointer(value: unknown, transport: boolean): RecordedBuildPointer {
  const pointer = value as Partial<BuildPointer> | null;
  if (
    typeof pointer !== "object" ||
    pointer === null ||
    pointer.schema !== 1 ||
    !isBuildVersion(pointer.version) ||
    typeof pointer.buildId !== "string" ||
    pointer.manifest !== buildManifestUrl(pointer.version)
  ) {
    throw new TypeError("Invalid build pointer");
  }
  if (
    pointer.groupedFirstInstall !== undefined &&
    (pointer.groupedFirstInstall !== true || pointer.groups === undefined)
  ) {
    throw new TypeError("Grouped first install requires build groups");
  }
  if (pointer.groups !== undefined) {
    if (
      !Array.isArray(pointer.groups) ||
      pointer.groups.length < 1 ||
      pointer.groups.length > MAX_UPDATE_UNITS
    ) {
      throw new TypeError("Invalid build groups");
    }
    const seen = new Set<string>();
    for (const value of pointer.groups) {
      const group = parseBuildArchiveReference(value);
      const { encodedByteSize, encoding, soundFormat } = value as {
        readonly encodedByteSize?: unknown;
        readonly encoding?: unknown;
        readonly soundFormat?: unknown;
      };
      if (
        group.byteSize > BUILD_ARCHIVE_PART_BYTES ||
        seen.has(group.sha256) ||
        (soundFormat !== undefined && (typeof soundFormat !== "string" || soundFormat === "")) ||
        ((transport || encoding !== undefined || encodedByteSize !== undefined) &&
          (encoding !== "gzip" || !isTransferSize(encodedByteSize)))
      ) {
        throw new TypeError("Invalid or duplicate build group");
      }
      seen.add(group.sha256);
    }
  }
  return pointer as RecordedBuildPointer;
}

// A group transport's byte length: positive and at most BUILD_ARCHIVE_PART_BYTES.
function isTransferSize(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1 &&
    value <= BUILD_ARCHIVE_PART_BYTES
  );
}

function parseBuildArchiveReference(value: unknown): BuildArchiveReference {
  const archive = value as Partial<BuildArchiveReference> | null;
  if (
    typeof archive !== "object" ||
    archive === null ||
    archive.schema !== 1 ||
    typeof archive.byteSize !== "number" ||
    !Number.isSafeInteger(archive.byteSize) ||
    archive.byteSize < 1 ||
    typeof archive.sha256 !== "string" ||
    !SHA256_HEX.test(archive.sha256)
  ) {
    throw new TypeError("Invalid build archive reference");
  }
  return archive as BuildArchiveReference;
}

// Checks a manifest read from a record or the network: its schema, version, each file's
// root-relative URL, full SHA-256 and byte size, unique URLs, and boot files that are build
// files. Throws TypeError.
export function parseBuildManifest(value: unknown): BuildManifest {
  const manifest = value as BuildManifest;
  if (
    typeof value !== "object" ||
    value === null ||
    manifest.schema !== 1 ||
    !isBuildVersion(manifest.version) ||
    typeof manifest.buildId !== "string" ||
    !Array.isArray(manifest.files) ||
    typeof manifest.sounds !== "object" ||
    manifest.sounds === null ||
    !Array.isArray(manifest.boot)
  ) {
    throw new TypeError("Invalid build manifest");
  }
  const urls = new Set<string>();
  for (const file of manifest.files) {
    if (
      typeof file !== "object" ||
      file === null ||
      typeof file.url !== "string" ||
      !file.url.startsWith("/") ||
      file.url.startsWith("//") ||
      urls.has(file.url) ||
      typeof file.sha256 !== "string" ||
      !SHA256_HEX.test(file.sha256) ||
      !Number.isSafeInteger(file.byteSize) ||
      file.byteSize < 0
    ) {
      throw new TypeError(`Invalid build manifest file: ${String(file?.url)}`);
    }
    urls.add(file.url);
  }
  if (!manifest.boot.every((url) => typeof url === "string" && urls.has(url))) {
    throw new TypeError("Invalid build manifest boot files");
  }
  return manifest;
}

// The extension of a URL's last segment, such as "ogg" for /assets/hit-1a2b3c4d.ogg, or undefined
// where the segment has none.
export function urlExtension(url: string): string | undefined {
  const segment = url.slice(url.lastIndexOf("/") + 1);
  const dot = segment.lastIndexOf(".");
  return dot === -1 ? undefined : segment.slice(dot + 1);
}

// A sound alternative's format: its URL's extension.
export function soundFormatOf(url: string): string | undefined {
  return urlExtension(url);
}

// The manifest the page installs and saves for a build on this device, given the sound format the
// page plays. With soundFormat, each sound keeps only its alternatives in that format, and a sound
// with none keeps no alternative; files leave the other alternatives out, and a boot
// file that is a left-out alternative becomes its sound's kept one. Without soundFormat, every
// alternative stays. The router serves only the saved manifest's files, so a left-out alternative
// requested later goes to the network.
export function installedManifest(
  soundFormat: string | undefined,
  manifest: BuildManifest,
): InstalledManifest {
  // Each left-out alternative, mapped to its sound's kept alternative, if any.
  const leftOut = new Map<string, string | undefined>();
  const sounds: Record<string, readonly string[]> = {};
  for (const [logical, alternatives] of Object.entries(manifest.sounds)) {
    const kept =
      soundFormat === undefined
        ? alternatives
        : alternatives.filter((url) => soundFormatOf(url) === soundFormat);
    for (const url of alternatives) {
      if (!kept.includes(url)) {
        leftOut.set(url, kept[0]);
      }
    }
    if (kept.length > 0) {
      sounds[logical] = kept;
    }
  }
  const boot = manifest.boot.flatMap((url) => {
    if (!leftOut.has(url)) {
      return [url];
    }
    const kept = leftOut.get(url);
    return kept === undefined ? [] : [kept];
  });
  return {
    boot: [...new Set(boot)],
    buildId: manifest.buildId,
    files: manifest.files.filter((file) => !leftOut.has(file.url)),
    schema: manifest.schema,
    sounds,
    version: manifest.version,
    ...(soundFormat === undefined ? {} : { soundFormat }),
  };
}

// The pointer a device installs, given the sound format the page plays: its groups reduced to
// those without a sound format plus those in soundFormat. Without soundFormat, or without groups,
// the pointer is unchanged. Launch, the group store's marker and the router read the reduced
// pointer, as they read installedManifest.
export function installedPointer(
  soundFormat: string | undefined,
  pointer: BuildPointer,
): BuildPointer {
  const { groups } = pointer;
  if (soundFormat === undefined || groups === undefined) {
    return pointer;
  }
  const kept = groups.filter(
    (group) => group.soundFormat === undefined || group.soundFormat === soundFormat,
  );
  return kept.length === groups.length ? pointer : { ...pointer, groups: kept };
}
