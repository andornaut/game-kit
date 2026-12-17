import { describe, expect, it, vi } from "vitest";

import { outsidePublicDirectory, readPublicFile, requirePublicFile } from "./publicFile.ts";

const failure = (code: string | undefined, message: string) =>
  Object.assign(new Error(message), code === undefined ? {} : { code });

function context(read: (path: string) => Promise<Uint8Array>) {
  return { fs: { readFile: vi.fn(read) }, publicDir: "/site/public" };
}

describe("outsidePublicDirectory", () => {
  it.each([
    ["/art/a.png", false],
    ["/a..b.png", false],
    ["art/a.png", true],
    ["//cdn.test/a.png", true],
    ["/art/../a.png", true],
    ["/..", true],
  ])("judges %s outside: %s", (url, outside) => {
    expect(outsidePublicDirectory(url)).toBe(outside);
  });
});

describe("readPublicFile", () => {
  it("reads a file under the public directory", async () => {
    const files = context(async () => new Uint8Array([1]));
    await expect(readPublicFile(files, "/art/a.png")).resolves.toEqual(new Uint8Array([1]));
    expect(files.fs.readFile).toHaveBeenCalledWith("/site/public/art/a.png");
  });

  it("refuses a URL outside the public directory without reading it", async () => {
    const files = context(async () => new Uint8Array([1]));
    await expect(readPublicFile(files, "/art/../../secret")).rejects.toThrow(
      "/art/../../secret is not a root-relative URL in the public directory",
    );
    expect(files.fs.readFile).not.toHaveBeenCalled();
  });

  it("finds nothing without a public directory and never reads the filesystem root", async () => {
    const files = { ...context(async () => new Uint8Array([1])), publicDir: "" };
    await expect(readPublicFile(files, "/a.png")).resolves.toBeUndefined();
    await expect(requirePublicFile(files, "/a.png")).rejects.toThrow(
      "/a.png is not in the public directory, which the build turns off",
    );
    expect(files.fs.readFile).not.toHaveBeenCalled();
  });

  it.each(["ENOENT", "ENOTDIR"])("finds nothing for %s", async (code) => {
    const files = context(() => Promise.reject(failure(code, `${code}: no file`)));
    await expect(readPublicFile(files, "/a.png")).resolves.toBeUndefined();
    await expect(requirePublicFile(files, "/a.png")).rejects.toThrow(
      "/a.png is not in /site/public",
    );
  });

  it.each([
    ["EACCES", "EACCES: permission denied", "EACCES: permission denied"],
    ["EIO", "input failed", "EIO: input failed"],
    [undefined, "broken", "broken"],
  ])("names the URL, directory and %s for another read error", async (code, message, detail) => {
    const error = failure(code, message);
    const files = context(() => Promise.reject(error));
    const read = readPublicFile(files, "/a.png");
    await expect(read).rejects.toThrow(`cannot read /a.png in /site/public: ${detail}`);
    await expect(read).rejects.toMatchObject({ cause: error });
  });
});
