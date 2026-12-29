import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adapterFor } from "../agents/index.js";
import { contextPct } from "../quote.js";

const claude = adapterFor("claude");
const windowOf = (meta, dflt = {}, argv = []) => claude.window(meta, dflt, argv);
const opus = (used = 1000) => ({ model: "claude-opus-5-6", used });

test("the set auto-compact window is what the context is a share of, as in Claude's own status line", () => {
  assert.equal(windowOf(opus(330385), { envWindow: "500000" }), 500000);
  assert.equal(contextPct(330385, 500000), 66);
});

test("the environment wins over the flag, the flag over the model's setting, that over the general one", () => {
  const dflt = { envWindow: "500000", modelWindows: { "claude-opus-5-6": 300000 }, compactWindow: "200000" };
  assert.equal(windowOf(opus(), dflt, ["claude", "--autocompact", "600k"]), 500000);
  assert.equal(windowOf(opus(), { ...dflt, envWindow: null }, ["claude", "--autocompact", "600k"]), 600000);
  assert.equal(windowOf(opus(), { ...dflt, envWindow: null }), 300000);
  assert.equal(windowOf(opus(), { compactWindow: "200000" }), 200000);
});

test("with nothing set a model of a million tokens compacts at 400 thousand, an older one at its 200 thousand", () => {
  assert.equal(windowOf(opus()), 400000);
  assert.equal(windowOf({ model: "claude-haiku-5-5", used: 1 }), 400000);
  assert.equal(windowOf({ model: "claude-sonnet-4-6", used: 1 }), 200000);
  assert.equal(windowOf({ model: "claude-haiku-4-5-20251001", used: 1 }), 200000);
});

test("no window is larger than the model's, and compaction switched off leaves the model's", () => {
  assert.equal(windowOf({ model: "claude-haiku-4-5", used: 1 }, { envWindow: "500000" }), 200000);
  assert.equal(windowOf(opus(), { autoCompact: false, envWindow: "500000" }), 1000000);
  assert.equal(windowOf(opus(), { disable1m: true }), 200000);
});

test("an unknown window shows no share: an unknown model, an old model asked for a million, or more used than the window", () => {
  assert.equal(windowOf({ model: "claude-next", used: 1 }), null);
  assert.equal(windowOf({ used: 300000 }), null);
  assert.equal(windowOf({ model: "claude-sonnet-4-6", used: 300000 }), null);
  assert.equal(windowOf({ model: "claude-sonnet-4-6", used: 1, alias: "sonnet[1m]" }), null);
  assert.equal(windowOf(opus(700000), { envWindow: "500000" }), null);
});

test("until the settings are read no share is shown; a window the log gives wins", () => {
  assert.equal(claude.window(opus(), undefined), null);
  assert.equal(claude.window({ used: 1, window: 500000 }, undefined), 500000);
});

test("a value Claude ignores is ignored", () => {
  assert.equal(windowOf(opus(), { envWindow: "200" }), 400000);
  assert.equal(windowOf(opus(), { compactWindow: "auto" }), 400000);
});

test("the settings script reads the window settings of the user's file", () => {
  const home = mkdtempSync(join(tmpdir(), "claude-window-"));
  try {
    mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ env: { CLAUDE_CODE_AUTO_COMPACT_WINDOW: "500000" }, autoCompactWindow: 300000, autoCompactEnabled: false,
      modelSettings: { "claude-opus-5-6": { autoCompactWindow: 250000 } } }));
    const out = execFileSync("sh", ["-c", claude.defaultsScript], { env: { PATH: process.env.PATH, HOME: home } }).toString();
    const got = claude.parseDefaults(Object.fromEntries(out.split("\n").filter(Boolean).map((l) => l.split("\t"))));
    assert.deepEqual([got.envWindow, got.compactWindow, got.modelWindows, got.autoCompact], ["500000", "300000", { "claude-opus-5-6": 250000 }, false]);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
