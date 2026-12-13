import type { Environment, HookHandler, Plugin, ResolvedConfig, Rolldown } from "vite";

import { cacheKeyFor, MAX_PLAY_HEADERS_BYTES, parsePlayHeaders } from "../../web/pwa/index.ts";
import { type HeadersRule, pathMatches, servedPath } from "../securityHeaders.ts";
import { sha256Hex } from "./precache/buildArchiveFiles.ts";

export type SecurityHeaderContext = ThisParameterType<
  HookHandler<NonNullable<Plugin["generateBundle"]>>
>;
type ReadRules = (
  context: SecurityHeaderContext,
  bundle: Rolldown.OutputBundle,
) => Promise<readonly HeadersRule[]>;

// Config resolution completes before either post hook runs, in either plugin order.
export const securityHeaderRules = new WeakMap<ResolvedConfig, ReadRules>();

export const emittedSecurityHeaders = new WeakSet<Environment>();

export const expectedPlayHeaders = new WeakMap<
  Environment,
  { readonly fileName: string; readonly policy: string | undefined }
>();

export function playHeaderPolicy(
  rules: readonly HeadersRule[],
  fileName: string,
  html: string | Uint8Array,
): string | undefined {
  const path = servedPath(fileName);
  const values = new Map<string, string>();
  for (const { headers, path: selector } of rules.filter((rule) => pathMatches(rule.path, path))) {
    for (const [name, value] of headers) {
      const key = name.toLowerCase();
      if (key !== "content-security-policy" && key !== "cache-control") {
        continue;
      }
      if (values.has(key)) {
        throw new TypeError(
          `Grouped Play path ${path} matches multiple ${name} values (including ${selector})`,
        );
      }
      values.set(key, value);
    }
  }
  const csp = values.get("content-security-policy");
  const cacheControl = values.get("cache-control");
  if (csp === undefined || cacheControl === undefined) {
    return undefined;
  }
  const bytes = typeof html === "string" ? new TextEncoder().encode(html) : html;
  const record = JSON.stringify(
    parsePlayHeaders({
      cacheControl,
      csp,
      pageSha256: sha256Hex(bytes),
      path: cacheKeyFor(`/${fileName}`),
    }),
  );
  if (Buffer.byteLength(record) > MAX_PLAY_HEADERS_BYTES) {
    throw new RangeError("Grouped Play response headers are too large");
  }
  return record;
}
