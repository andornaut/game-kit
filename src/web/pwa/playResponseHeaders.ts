import { isRecord } from "../../json.ts";

export const PLAY_HEADERS_PREFIX = "/_game-kit-play-headers-";
export const MAX_PLAY_HEADERS_BYTES = 16 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;

export interface PlayResponseHeaders {
  readonly path: string;
  readonly pageSha256: string;
  readonly csp: string;
  readonly cacheControl: string;
}

export function playHeadersUrl(digest: string): string {
  return `${PLAY_HEADERS_PREFIX}${digest}.json`;
}

// Only the two generated document headers may be replayed.
export function parsePlayHeaders(value: unknown): PlayResponseHeaders {
  const header = (input: unknown): input is string =>
    typeof input === "string" && /^[ -~]+$/.test(input) && input.trim() === input;
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 4 ||
    typeof value.path !== "string" ||
    !value.path.startsWith("/") ||
    value.path.startsWith("//") ||
    typeof value.pageSha256 !== "string" ||
    !SHA256.test(value.pageSha256) ||
    !header(value.csp) ||
    !header(value.cacheControl)
  ) {
    throw new TypeError("Invalid grouped Play response headers");
  }
  return {
    cacheControl: value.cacheControl,
    csp: value.csp,
    pageSha256: value.pageSha256,
    path: value.path,
  };
}
