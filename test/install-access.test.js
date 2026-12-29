import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseConfig } from "../mods/patchbay/lib/config.js";
import { coordinatorFlags } from "../mods/patchbay/lib/coordinator-settings.js";
import { freshPick } from "../mods/patchbay/lib/launch.js";

const SCRIPT = fileURLToPath(new URL("../scripts/access.mjs", import.meta.url));
const OWNERS = { version: 1, language: "ru", coordinator: { limit: 10 }, sessionStarts: { limit: 20 } };

function home(t, { installed, config }) {
  const root = mkdtempSync(join(tmpdir(), "pb-access-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (installed) mkdirSync(join(root, "mods/patchbay/lib"), { recursive: true });
  if (installed === "new") writeFileSync(join(root, "mods/patchbay/lib/access.js"), "");
  const file = join(root, "data/patchbay/config.json");
  if (config !== undefined) {
    mkdirSync(join(root, "data/patchbay"), { recursive: true });
    writeFileSync(file, typeof config === "string" ? config : JSON.stringify(config));
  }
  execFileSync(process.execPath, [SCRIPT, root], { stdio: "pipe" });
  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

const behaviour = (raw) => {
  const c = parseConfig(raw ?? "{}", "/h");
  return { newSession: freshPick(c.access).perm, coordinator: coordinatorFlags("claude", c.coordinator, c.access),
    starts: c.sessionStarts.perm };
};
const FULL = { newSession: "full", coordinator: ["--dangerously-skip-permissions"], starts: "full" };
const ASK = { newSession: "ask", coordinator: ["--permission-mode", "manual"], starts: "ask" };

test("an install made before the setting keeps full access and everything else it had", (t) => {
  const after = home(t, { installed: "old", config: OWNERS });
  assert.deepEqual(behaviour(after), FULL);
  assert.deepEqual(JSON.parse(after), { ...OWNERS, access: "full" });
});

test("an install made before the setting and never configured keeps full access too", (t) => {
  assert.deepEqual(behaviour(home(t, { installed: "old" })), FULL);
});

test("a new person's agents ask, on the first install and on every one after it", (t) => {
  for (const state of [{}, { installed: "new" }, { installed: "new", config: OWNERS }, { config: OWNERS }]) {
    const after = home(t, state);
    assert.deepEqual(behaviour(after), ASK);
    assert.equal(String(after).includes("access"), false);
  }
});

test("a choice already written is never changed", (t) => {
  assert.deepEqual(behaviour(home(t, { installed: "old", config: { access: "ask" } })), ASK);
});

test("a settings file that cannot be read stops the script and is left as it is", (t) => {
  assert.throws(() => home(t, { installed: "old", config: "{ nope" }), /nothing changed/);
});
