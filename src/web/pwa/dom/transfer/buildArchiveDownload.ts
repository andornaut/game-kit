import { type BuildGroupReference, buildGroupUrl } from "../../index.ts";
import { checkArchiveDigest, inflateGzip, readExactArchiveBytes } from "./verifiedArchiveBytes.ts";

interface ArchiveDownloadContext {
  // A background download waits here before its request, such as for visibility.
  readonly beforeTransfer?: (signal: AbortSignal) => Promise<void>;
  readonly clearTimeout: (handle: unknown) => void;
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly inactivityMs: number;
  readonly now: () => number;
  readonly setTimeout: (callback: () => void, ms: number) => unknown;
  readonly signal: AbortSignal;
  // Transport bytes received so far and the transport's total.
  readonly onBytes?: (received: number, total: number) => void;
}

/** Reads one group's transport and returns its verified decoded archive. */
export async function downloadBuildGroup(
  context: ArchiveDownloadContext,
  group: BuildGroupReference,
): Promise<Blob> {
  if (typeof DecompressionStream !== "function") {
    throw new TypeError("This browser cannot decode compressed build groups");
  }
  const url = buildGroupUrl(group);
  const encoded = await transfer(context, url, group.encodedByteSize);
  // Decoding stops as soon as the output exceeds the archive size, so it cannot grow unbounded.
  const bytes = new Uint8Array(group.byteSize);
  await readExactArchiveBytes(
    inflateGzip(new Uint8Array(await encoded.arrayBuffer())),
    bytes,
    `Decoded build group ${url}`,
  );
  context.signal.throwIfAborted();
  await checkArchiveDigest(bytes, group.sha256, `Build group ${url}`);
  return new Blob([bytes]);
}

async function transfer(
  context: ArchiveDownloadContext,
  url: string,
  byteSize: number,
): Promise<Blob> {
  const { beforeTransfer, clearTimeout, fetch, inactivityMs, now, onBytes, setTimeout, signal } =
    context;
  signal.throwIfAborted();
  if (!Number.isSafeInteger(inactivityMs) || inactivityMs <= 0) {
    throw new RangeError("Invalid build archive inactivity timeout");
  }
  const run = new AbortController();
  const abort = () => run.abort(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  const stopped = new Promise<never>((_resolve, reject) => {
    run.signal.addEventListener("abort", () => reject(run.signal.reason), { once: true });
  });
  let last = now();
  let timer: unknown;
  const arm = (ms: number) => {
    timer = setTimeout(() => {
      const remaining = inactivityMs - (now() - last);
      if (remaining <= 0) {
        run.abort(new Error("Build archive download stopped progressing"));
      } else {
        arm(remaining);
      }
    }, ms);
  };
  try {
    if (beforeTransfer !== undefined) {
      await Promise.race([beforeTransfer(run.signal), stopped]);
    }
    run.signal.throwIfAborted();
    last = now();
    arm(inactivityMs);
    const response = await Promise.race([
      fetch(url, { cache: "no-store", redirect: "error", signal: run.signal }),
      stopped,
    ]);
    last = now();
    if (response.status !== 200 || response.redirected || response.body === null) {
      throw new TypeError("Build group transport unavailable");
    }
    const chunks: BlobPart[] = [];
    let received = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        // eslint-disable-next-line no-await-in-loop
        const { done, value } = await Promise.race([reader.read(), stopped]);
        run.signal.throwIfAborted();
        if (done) {
          break;
        }
        last = now();
        received += value.byteLength;
        if (received > byteSize) {
          throw new RangeError("Build group transport exceeds its expected size");
        }
        chunks.push(value);
        onBytes?.(received, byteSize);
      }
    } catch (error) {
      void reader.cancel(error).catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
    if (received !== byteSize) {
      throw new RangeError("Incomplete build group transport");
    }
    return new Blob(chunks);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}
