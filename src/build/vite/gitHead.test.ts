import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { gitHead, gitSourceState } from "./gitHead.ts";

const scratch = mkdtempSync(join(tmpdir(), "git-head-"));
afterAll(() => rmSync(scratch, { force: true, recursive: true }));

// A repository with one commit holding a tracked file and a .gitignore.
function repository(name: string): string {
  const root = join(scratch, name);
  execFileSync("git", ["init", "--quiet", root]);
  writeFileSync(join(root, ".gitignore"), "ignored.txt\n");
  writeFileSync(join(root, "tracked.txt"), "one\n");
  execFileSync("git", ["-C", root, "add", "."]);
  execFileSync("git", [
    "-C",
    root,
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.invalid",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "-m",
    "Fixture",
  ]);
  return root;
}

describe("gitSourceState", () => {
  it("reads HEAD trimmed and a clean tree, ignored files aside", () => {
    const root = repository("clean");
    writeFileSync(join(root, "ignored.txt"), "build output\n");
    const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], { encoding: "utf8" });
    expect(gitHead(root)).toBe(head.trim());
    expect(gitSourceState(root)).toEqual({ dirty: false, head: head.trim() });
  });

  it("counts a changed tracked file and an untracked nonignored file as dirty", () => {
    const changed = repository("changed");
    writeFileSync(join(changed, "tracked.txt"), "two\n");
    expect(gitSourceState(changed).dirty).toBe(true);
    const untracked = repository("untracked");
    writeFileSync(join(untracked, "new.txt"), "new\n");
    expect(gitSourceState(untracked)).toEqual({ dirty: true, head: gitHead(untracked) });
  });

  it("throws outside a repository, as gitHead does", () => {
    const outside = mkdtempSync(join(tmpdir(), "git-head-outside-"));
    try {
      expect(() => gitHead(outside)).toThrow();
      expect(() => gitSourceState(outside)).toThrow();
    } finally {
      rmSync(outside, { force: true, recursive: true });
    }
  });
});
