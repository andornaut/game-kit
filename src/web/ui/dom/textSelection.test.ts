import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, it } from "vitest";

const css = readFileSync(join(import.meta.dirname, "textSelection.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

// Each rule's selector and declarations, in order.
const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(([, selector, body]) => ({
  body: Object.fromEntries(
    (body ?? "")
      .split(";")
      .map((part) => part.split(":").map((side) => side.trim()))
      .filter(([name]) => name !== ""),
  ),
  selector: (selector ?? "").trim(),
}));

it("turns selection and the long-press callout off at the root and on for text fields", () => {
  expect(rules).toEqual([
    {
      body: {
        "-webkit-touch-callout": "none",
        "-webkit-user-select": "none",
        "user-select": "none",
      },
      selector: ":where(html)",
    },
    {
      body: {
        "-webkit-touch-callout": "default",
        "-webkit-user-select": "text",
        "user-select": "text",
      },
      selector: ":where(input, textarea, :read-write)",
    },
  ]);
});
