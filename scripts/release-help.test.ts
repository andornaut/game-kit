import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

it.each([
  ["check.ts", "Usage: check.ts [release-directory]"],
  ["pack.ts", "Usage: pack.ts <output-directory>"],
])("%s prints usage for either help flag", (file, usage) => {
  const path = fileURLToPath(new URL(file, import.meta.url));
  for (const flag of ["--help", "-h"]) {
    const result = spawnSync(process.execPath, [path, flag], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(usage);
    expect(result.stderr).toBe("");
  }
});
