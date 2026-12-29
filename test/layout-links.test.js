import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const layout = JSON.parse(readFileSync("layouts/patchbay.json", "utf8"));

test("a cmd-click on a terminal's file:line goes to a mod that declares a file link handler, so it opens a code tab", () => {
  assert.ok(layout.link_handlers.length > 0);
  for (const name of layout.link_handlers) {
    const path = `mods/${name}/mod.json`;
    assert.ok(existsSync(path), path);
    const mod = JSON.parse(readFileSync(path, "utf8"));
    assert.ok((mod.link_handlers ?? []).some((h) => h.kind === "file"), name);
  }
  assert.deepEqual(layout.link_handlers, ["patchbay-code"]);
});
