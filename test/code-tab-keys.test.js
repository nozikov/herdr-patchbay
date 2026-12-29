import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CODE_TAB_KEYS } from "../mods/patchbay/lib/shortcuts.js";

test("the settings page shows the keys the code tab really handles, since they live in the tab and not in keys.json", () => {
  const jump = readFileSync("mods/patchbay-code/jump.js", "utf8");
  const shown = Object.fromEntries(CODE_TAB_KEYS);
  for (const key of [shown.codeDeclaration, shown.codeUsages, shown.codeBack, shown.codeNextChange, shown.codePrevChange]) assert.ok(jump.includes(`"${key}"`), key);
  assert.ok(jump.includes('"ctrl-_"') && jump.includes(`"${shown.codeForward}"`), shown.codeForward);
});
