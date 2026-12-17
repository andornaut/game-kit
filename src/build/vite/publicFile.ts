// Reads a game's public directory by root-relative URL for the build plugins that ship its files.

// A plugin context's file system and Vite's resolved public directory, "" when publicDir is false.
interface PublicFileContext {
  readonly fs: { readFile(path: string): Promise<Uint8Array> };
  readonly publicDir: string;
}

// A URL that cannot name a file inside the public directory: not root-relative, protocol-relative
// (//host/...) or holding a ".." segment.
export function outsidePublicDirectory(url: string): boolean {
  return !url.startsWith("/") || url.startsWith("//") || url.split("/").includes("..");
}

// The bytes of the public file at a root-relative URL, or undefined when nothing is at that path
// (ENOENT or ENOTDIR) or the build has no public directory. Throws for a URL outside the public
// directory (outsidePublicDirectory) and for any other read error, such as EISDIR for a
// directory, naming the URL and publicDir with the error's code and message. The read error is
// the thrown error's cause. Neither an outside URL nor a build without a public directory reads
// the file system.
export async function readPublicFile(
  { fs, publicDir }: PublicFileContext,
  url: string,
): Promise<Uint8Array | undefined> {
  if (outsidePublicDirectory(url)) {
    throw new Error(`${url} is not a root-relative URL in the public directory`);
  }
  if (publicDir === "") {
    return undefined;
  }
  try {
    return await fs.readFile(`${publicDir}${url}`);
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return undefined;
    }
    const detail =
      code === undefined || message.startsWith(`${code}:`) ? message : `${code}: ${message}`;
    throw new Error(`cannot read ${url} in ${publicDir}: ${detail}`, { cause: error });
  }
}

// readPublicFile's bytes, throwing for a URL with nothing at its path as not in publicDir.
export async function requirePublicFile(
  context: PublicFileContext,
  url: string,
): Promise<Uint8Array> {
  const bytes = await readPublicFile(context, url);
  if (bytes === undefined) {
    throw new Error(
      `${url} is not in ${context.publicDir || "the public directory, which the build turns off"}`,
    );
  }
  return bytes;
}
