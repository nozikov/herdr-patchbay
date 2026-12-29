import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const MODS = fileURLToPath(new URL("../mods/", import.meta.url));
const SHIPPED_ON_THEIR_OWN = ["patchbay-chat", "patchbay-models", "patchbay-picture", "patchbay-code", "patchbay-files",
  "patchbay-disk", "patchbay-ports", "patchbay-notices"];

const sources = (mod) => readdirSync(`${MODS}${mod}`, { recursive: true })
  .filter((file) => file.endsWith(".js") && !/^(test|vendor)\//.test(file));
const filesNamed = (text) => [...text.matchAll(/["'`]mods\/(patchbay[a-z-]*)\/([^"'`$]+\.(?:svg|png|ttf|js))["'`]/g)];

test("a mod offered on its own names no file of another mod, so nothing is missing without Patchbay", () => {
  const foreign = [];
  for (const mod of SHIPPED_ON_THEIR_OWN) {
    for (const file of sources(mod)) {
      for (const [, owner, path] of filesNamed(readFileSync(`${MODS}${mod}/${file}`, "utf8"))) {
        if (owner !== mod) foreign.push(`${mod}/${file}: ${owner}/${path}`);
        else assert.ok(existsSync(`${MODS}${mod}/${path}`), `${mod}/${path} is missing`);
      }
    }
  }
  assert.deepEqual(foreign, []);
});
