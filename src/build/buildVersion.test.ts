import { describe, expect, it } from "vitest";

import {
  buildMetadata,
  CI_COMMIT_VARIABLE,
  shortCommit,
  SOURCE_CLEAN_VARIABLE,
  SOURCE_REVISION_VARIABLE,
  UNKNOWN_COMMIT,
} from "./buildVersion.ts";

const CI_SHA = "16d17c38a1b2c3d4e5f60718293a4b5c6d7e8f90";
const HEAD_SHA = "0123456789abcdef0123456789abcdef01234567";

const head = () => `${HEAD_SHA}\n`;
const noGit = () => {
  throw new Error("not a git repository");
};

describe("shortCommit", () => {
  it.each([
    { ci: CI_SHA, expected: CI_SHA.slice(0, 8), name: "CI's variable", readHead: head },
    {
      ci: ` ${CI_SHA.toUpperCase()}\n`,
      expected: CI_SHA.slice(0, 8),
      name: "CI's variable, trimmed and lower-cased",
      readHead: noGit,
    },
    { ci: undefined, expected: HEAD_SHA.slice(0, 8), name: "git's HEAD", readHead: head },
    {
      ci: "",
      expected: HEAD_SHA.slice(0, 8),
      name: "git's HEAD for an empty variable",
      readHead: head,
    },
    {
      ci: "not-a-sha",
      expected: HEAD_SHA.slice(0, 8),
      name: "git's HEAD for a bad variable",
      readHead: head,
    },
    { ci: undefined, expected: UNKNOWN_COMMIT, name: "the fallback without git", readHead: noGit },
    {
      ci: undefined,
      expected: UNKNOWN_COMMIT,
      name: "the fallback for bad git output",
      readHead: () => "",
    },
  ])("takes $name", ({ ci, expected, readHead }) => {
    expect(shortCommit(readHead, { [CI_COMMIT_VARIABLE]: ci })).toBe(expected);
  });
});

describe("buildMetadata", () => {
  it("shares one immutable full clean identity while retaining the short label", () => {
    let reads = 0;
    const metadata = buildMetadata(() => {
      reads++;
      return { dirty: false, head: `${HEAD_SHA}\n` };
    }, {});
    expect(metadata).toEqual({ buildId: HEAD_SHA, commit: HEAD_SHA.slice(0, 8) });
    expect(reads).toBe(1);
    expect(Object.isFrozen(metadata)).toBe(true);
    expect(
      buildMetadata(() => ({ dirty: false, head: CI_SHA }), {
        [CI_COMMIT_VARIABLE]: ` ${CI_SHA.toUpperCase()}\n`,
      }),
    ).toEqual({ buildId: CI_SHA, commit: CI_SHA.slice(0, 8) });
  });

  it("keeps legacy labels but withholds grouped identity for dirty, mismatched or absent source", () => {
    expect(buildMetadata(() => ({ dirty: true, head: HEAD_SHA }), {})).toEqual({
      buildId: undefined,
      commit: HEAD_SHA.slice(0, 8),
    });
    expect(
      buildMetadata(() => ({ dirty: false, head: HEAD_SHA }), { [CI_COMMIT_VARIABLE]: CI_SHA }),
    ).toEqual({ buildId: undefined, commit: CI_SHA.slice(0, 8) });
    expect(
      buildMetadata(
        () => {
          throw new Error("no Git");
        },
        { [CI_COMMIT_VARIABLE]: CI_SHA },
      ),
    ).toEqual({ buildId: undefined, commit: CI_SHA.slice(0, 8) });
    expect(buildMetadata(() => ({ dirty: false, head: "dev" }), {})).toEqual({
      buildId: undefined,
      commit: UNKNOWN_COMMIT,
    });
  });

  describe("source attestation", () => {
    const attested = (revision: string | undefined, clean: string | undefined) => ({
      [SOURCE_CLEAN_VARIABLE]: clean,
      [SOURCE_REVISION_VARIABLE]: revision,
    });

    it("loses to readable Git source", () => {
      expect(
        buildMetadata(() => ({ dirty: true, head: HEAD_SHA }), attested(CI_SHA, "true")),
      ).toEqual({ buildId: undefined, commit: HEAD_SHA.slice(0, 8) });
      expect(
        buildMetadata(() => ({ dirty: false, head: HEAD_SHA }), attested(CI_SHA, "true")),
      ).toEqual({ buildId: HEAD_SHA, commit: HEAD_SHA.slice(0, 8) });
    });

    it("stands in for absent Git with a clean revision, alone or matching the CI commit", () => {
      expect(buildMetadata(noGit, attested(` ${HEAD_SHA.toUpperCase()}\n`, "true"))).toEqual({
        buildId: HEAD_SHA,
        commit: HEAD_SHA.slice(0, 8),
      });
      expect(
        buildMetadata(noGit, { ...attested(CI_SHA, "true"), [CI_COMMIT_VARIABLE]: CI_SHA }),
      ).toEqual({ buildId: CI_SHA, commit: CI_SHA.slice(0, 8) });
    });

    it("withholds grouped identity for a dirty revision or one the CI commit contradicts", () => {
      expect(buildMetadata(noGit, attested(HEAD_SHA, "false"))).toEqual({
        buildId: undefined,
        commit: HEAD_SHA.slice(0, 8),
      });
      expect(
        buildMetadata(noGit, { ...attested(HEAD_SHA, "true"), [CI_COMMIT_VARIABLE]: CI_SHA }),
      ).toEqual({ buildId: undefined, commit: CI_SHA.slice(0, 8) });
    });

    it.each([
      { clean: "true", name: "a short revision", revision: HEAD_SHA.slice(0, 8) },
      { clean: "true", name: "a non-hex revision", revision: `${HEAD_SHA.slice(0, 39)}g` },
      { clean: "true", name: "a missing revision", revision: undefined },
      { clean: "yes", name: "a clean flag other than true or false", revision: HEAD_SHA },
      { clean: "1", name: "a numeric clean flag", revision: HEAD_SHA },
      { clean: undefined, name: "a missing clean flag", revision: HEAD_SHA },
    ])("ignores the whole attestation for $name", ({ clean, revision }) => {
      expect(buildMetadata(noGit, attested(revision, clean))).toEqual({
        buildId: undefined,
        commit: UNKNOWN_COMMIT,
      });
    });
  });
});
