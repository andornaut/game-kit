import { describe, expect, it } from "vitest";

import {
  BUILD_ARCHIVE_PART_BYTES,
  buildGroupTransferBytes,
  buildGroupUrl,
  type BuildManifest,
  buildManifestUrl,
} from "./buildContract.ts";
import {
  installedManifest,
  installedPointer,
  parseBuildManifest,
  parseBuildPointer,
  parseRecordedBuildPointer,
  parseVersionRecord,
  soundFormatOf,
  versionRecordText,
} from "./buildRecords.ts";

const sha = (digit: string) => digit.repeat(64);

const valid: BuildManifest = {
  boot: ["/a.js"],
  buildId: "build-v1",
  files: [
    { byteSize: 1, sha256: sha("a"), url: "/a.js" },
    { byteSize: 2, sha256: sha("b"), url: "/b.json" },
    { byteSize: 2, sha256: sha("b"), url: "/c.json" },
  ],
  schema: 1,
  sounds: {},
  version: "v1",
};

describe("version records", () => {
  it("writes and reads the {version} body", () => {
    expect(parseVersionRecord(JSON.parse(versionRecordText("v1")))).toBe("v1");
    for (const body of [null, "v1", {}, { version: null }, { version: "" }, { version: "a/b" }]) {
      expect(parseVersionRecord(body)).toBeUndefined();
    }
    expect(() => versionRecordText("a b")).toThrow(TypeError);
  });
});

describe("parseBuildPointer", () => {
  it("accepts a pointer naming its version's manifest and ignores added fields", () => {
    const pointer = { buildId: "id", manifest: buildManifestUrl("v1"), schema: 1, version: "v1" };
    expect(parseBuildPointer({ ...pointer, later: true })).toMatchObject(pointer);
    for (const invalid of [
      { ...pointer, schema: 2 },
      { ...pointer, manifest: buildManifestUrl("v2") },
      { ...pointer, version: "" },
      { ...pointer, buildId: 1 },
    ]) {
      expect(() => parseBuildPointer(invalid)).toThrow(TypeError);
    }
  });

  it("accepts 100 independent groups and rejects ambiguous or oversized sets", () => {
    const pointer = { buildId: "id", manifest: buildManifestUrl("v1"), schema: 1, version: "v1" };
    const groups = Array.from({ length: 100 }, (_, index) => ({
      byteSize: 10,
      encodedByteSize: 5,
      encoding: "gzip",
      schema: 1,
      sha256: index.toString(16).padStart(64, "0"),
    }));
    expect(parseBuildPointer({ ...pointer, groups }).groups).toEqual(groups);
    expect(parseBuildPointer({ ...pointer, groupedFirstInstall: true, groups })).toHaveProperty(
      "groupedFirstInstall",
      true,
    );
    for (const invalid of [
      { groupedFirstInstall: true },
      { groupedFirstInstall: false, groups },
      { groups: [] },
      { groups: [...groups, { ...groups[0], sha256: sha("f") }] },
      { groups: [groups[0], groups[0]] },
      { groups: [{ ...groups[0], byteSize: BUILD_ARCHIVE_PART_BYTES + 1 }] },
      { groups: [{ ...groups[0], soundFormat: "" }] },
      { groups: [{ ...groups[0], soundFormat: 1 }] },
    ]) {
      expect(() => parseBuildPointer({ ...pointer, ...invalid })).toThrow(TypeError);
    }
  });

  it("accepts gzip groups and checks their transport size", () => {
    const pointer = { buildId: "id", manifest: buildManifestUrl("v1"), schema: 1, version: "v1" };
    const gzip = {
      byteSize: 90,
      encodedByteSize: 20,
      encoding: "gzip",
      schema: 1,
      sha256: sha("b"),
    };
    const groups = [gzip, { ...gzip, sha256: sha("c"), soundFormat: "ogg" }];
    const parsed = parseBuildPointer({ ...pointer, groupedFirstInstall: true, groups });
    expect(parsed.groups).toEqual(groups);
    expect(parsed.groups!.map(buildGroupUrl)).toEqual([
      `/.game-kit/group-${sha("b")}.bin`,
      `/.game-kit/group-${sha("c")}.bin`,
    ]);
    expect(parsed.groups!.map(buildGroupTransferBytes)).toEqual([20, 20]);
    for (const invalid of [
      { ...gzip, encoding: "br" },
      { ...gzip, encoding: undefined },
      { ...gzip, encodedByteSize: undefined },
      { ...gzip, encodedByteSize: 0 },
      { ...gzip, encodedByteSize: 2.5 },
      { ...gzip, encodedByteSize: BUILD_ARCHIVE_PART_BYTES + 1 },
    ]) {
      expect(() => parseBuildPointer({ ...pointer, groups: [invalid] })).toThrow(TypeError);
    }
  });

  it("reads a recorded pointer whose groups carry only their decoded identity", () => {
    const pointer = { buildId: "id", manifest: buildManifestUrl("v1"), schema: 1, version: "v1" };
    const groups = [{ byteSize: 10, schema: 1, sha256: sha("a"), soundFormat: "ogg" }];
    expect(parseRecordedBuildPointer({ ...pointer, groups }).groups).toEqual(groups);
    expect(() => parseBuildPointer({ ...pointer, groups })).toThrow(TypeError);
    expect(() =>
      parseRecordedBuildPointer({ ...pointer, groups: [{ ...groups[0], encodedByteSize: 5 }] }),
    ).toThrow(TypeError);
  });
});

describe("installedPointer", () => {
  const pointer = parseBuildPointer({
    buildId: "id",
    groupedFirstInstall: true,
    groups: [
      { byteSize: 10, encodedByteSize: 5, encoding: "gzip", schema: 1, sha256: sha("a") },
      {
        byteSize: 10,
        encodedByteSize: 5,
        encoding: "gzip",
        schema: 1,
        sha256: sha("b"),
        soundFormat: "m4a",
      },
      {
        byteSize: 10,
        encodedByteSize: 5,
        encoding: "gzip",
        schema: 1,
        sha256: sha("c"),
        soundFormat: "ogg",
      },
    ],
    manifest: buildManifestUrl("v1"),
    schema: 1,
    version: "v1",
  });

  it("keeps the groups without a format and those in the device's format", () => {
    const installed = installedPointer("ogg", pointer);
    expect(installed).toEqual({ ...pointer, groups: [pointer.groups![0], pointer.groups![2]] });
    expect(installedPointer("wav", pointer).groups).toEqual([pointer.groups![0]]);
  });

  it("keeps every group without a format and leaves a pointer without groups unchanged", () => {
    expect(installedPointer(undefined, pointer)).toBe(pointer);
    const plain = { buildId: "id", manifest: buildManifestUrl("v1"), schema: 1, version: "v1" };
    expect(installedPointer("ogg", parseBuildPointer(plain))).toEqual(plain);
  });
});

describe("parseBuildManifest", () => {
  it("accepts a manifest with fields another kit version writes, such as an earlier one's packs", () => {
    expect(parseBuildManifest(valid)).toBe(valid);
    const later = { ...valid, packs: [] };
    expect(parseBuildManifest(later)).toBe(later);
  });

  it("rejects malformed manifests", () => {
    for (const invalid of [
      { ...valid, schema: 2 },
      { ...valid, version: "a b" },
      { ...valid, files: [{ byteSize: 1, sha256: "A".repeat(64), url: "/a.js" }] },
      { ...valid, files: [{ byteSize: -1, sha256: sha("a"), url: "/a.js" }] },
      { ...valid, files: [{ byteSize: 1, sha256: sha("a"), url: "//evil/a.js" }] },
      { ...valid, files: [...valid.files, ...valid.files] },
      { ...valid, boot: undefined },
      { ...valid, boot: ["/missing.js"] },
    ]) {
      expect(() => parseBuildManifest(invalid)).toThrow(TypeError);
    }
  });
});

describe("installedManifest", () => {
  const withSounds: BuildManifest = {
    boot: ["/a.js", "/s/hit-1.m4a", "/s/hum-1.m4a"],
    buildId: "build-v1",
    files: [
      { byteSize: 1, sha256: sha("a"), url: "/a.js" },
      { byteSize: 3, sha256: sha("c"), url: "/s/hit-1.ogg" },
      { byteSize: 4, sha256: sha("d"), url: "/s/hit-1.m4a" },
      { byteSize: 5, sha256: sha("e"), url: "/s/hum-1.m4a" },
    ],
    schema: 1,
    sounds: { "/s/hit": ["/s/hit-1.ogg", "/s/hit-1.m4a"], "/s/hum": ["/s/hum-1.m4a"] },
    version: "v1",
  };

  it("names an alternative's format by its URL's extension", () => {
    expect(soundFormatOf("/assets/hit-1a2b.ogg")).toBe("ogg");
    expect(soundFormatOf("/a.b/hit")).toBeUndefined();
  });

  it("keeps only the chosen format's alternatives and every other file, and records the format", () => {
    expect(installedManifest("ogg", withSounds)).toEqual({
      boot: ["/a.js", "/s/hit-1.ogg"],
      buildId: "build-v1",
      files: [withSounds.files[0], withSounds.files[1]],
      schema: 1,
      soundFormat: "ogg",
      sounds: { "/s/hit": ["/s/hit-1.ogg"] },
      version: "v1",
    });
    expect(installedManifest("m4a", withSounds).files.map((file) => file.url)).toEqual([
      "/a.js",
      "/s/hit-1.m4a",
      "/s/hum-1.m4a",
    ]);
  });

  it("keeps every alternative without a format, and ignores a recorded format", () => {
    const all = installedManifest(undefined, {
      ...withSounds,
      soundFormat: "ogg",
    } as BuildManifest);
    expect(all).toEqual(withSounds);
    expect(all).not.toHaveProperty("soundFormat");
  });
});
