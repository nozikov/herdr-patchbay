import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeKeys, removeKeys, formatKeys, SECTION, NAME } from "../scripts/keys.mjs";

const OWNER = {
  global: { "cmd-t": "tab.new", "cmd-w": "tab.close" },
  terminal: { "cmd-c": "terminal.copy", "alt-left": "send:\u001bb" },
  "mod:chat": { "ctrl-f": "chat.find" },
  "layout:shepherdr": { "ctrl-shift-w": "tabs-tasks.close" },
};

test("keys: cmd-shift-k is in the layout section", () => {
  assert.equal(NAME, "layout:patchbay");
  assert.deepEqual(SECTION, {
    "cmd-shift-f": "patchbay.find",
    "cmd-k": "patchbay.jump",
    "cmd-e": "patchbay.next",
    "cmd-[": "patchbay.back",
    "cmd-]": "patchbay.forward",
    "cmd-t": "patchbay.new-now",
    "cmd-n": "patchbay.new",
    "cmd-w": "tab.settle",
    "cmd-j": "patchbay.view",
    "cmd-,": "patchbay.settings",
    "cmd-shift-k": "patchbay.tasks",
    "cmd-shift-j": "patchbay.sessions",
    "cmd-.": "patchbay.side",
    "cmd-shift-.": "patchbay.side-new",
    "cmd-i": "patchbay.ideas",
    "cmd-g": "patchbay.git",
    "cmd-shift-h": "patchbay.history",
    "cmd-shift-a": "patchbay.theme",
    "cmd-shift-u": "patchbay-ports.open",
  });
});

test("merge adds the section last and keeps global, terminal and other sections as they were", () => {
  const before = structuredClone(OWNER);
  const out = mergeKeys(OWNER, SECTION);
  assert.deepEqual(OWNER, before, "input not changed");
  assert.deepEqual(Object.keys(out), [...Object.keys(OWNER), NAME]);
  for (const k of Object.keys(OWNER)) assert.deepEqual(out[k], OWNER[k]);
  assert.deepEqual(out[NAME], SECTION);
  assert.notEqual(out[NAME], SECTION, "a copy, not the constant");
});

test("merge replaces an older Patchbay section in its place", () => {
  const old = { global: OWNER.global, [NAME]: { "cmd-j": "patchbay.old" }, terminal: OWNER.terminal };
  const out = mergeKeys(old, SECTION);
  assert.deepEqual(Object.keys(out), ["global", NAME, "terminal"]);
  assert.deepEqual(out[NAME], SECTION);
});

test("remove drops only the Patchbay section; merge then remove gives the same object and order", () => {
  const back = removeKeys(mergeKeys(OWNER, SECTION));
  assert.deepEqual(back, OWNER);
  assert.deepEqual(Object.keys(back), Object.keys(OWNER));
  assert.equal(removeKeys(OWNER), OWNER, "nothing to remove: the same object");
});

test("format: two spaces, control characters escaped, trailing newline as the original had it", () => {
  const text = `${JSON.stringify(OWNER, null, 2)}\n`;
  assert.equal(formatKeys(JSON.parse(text), text), text);
  assert.ok(text.includes("\\u001bb"));
  const bare = JSON.stringify(OWNER, null, 2);
  assert.equal(formatKeys(JSON.parse(bare), bare), bare);
});

test("format keeps the file's indent: 4 spaces, tabs; 2 when it has none", () => {
  for (const indent of [4, "\t", 2]) {
    const text = `${JSON.stringify(OWNER, null, indent)}\n`;
    assert.equal(formatKeys(JSON.parse(text), text), text, String(indent));
    const merged = formatKeys(mergeKeys(JSON.parse(text), SECTION), text);
    assert.equal(merged, `${JSON.stringify(mergeKeys(OWNER, SECTION), null, indent)}\n`);
    assert.equal(formatKeys(removeKeys(JSON.parse(merged)), merged), text);
  }
  assert.equal(formatKeys({ a: 1 }, "{}"), JSON.stringify({ a: 1 }, null, 2));
});

test("format round trip: merge then remove gives the original bytes", () => {
  const text = `${JSON.stringify(OWNER, null, 2)}\n`;
  const merged = formatKeys(mergeKeys(JSON.parse(text), SECTION), text);
  assert.notEqual(merged, text);
  assert.equal(formatKeys(removeKeys(JSON.parse(merged)), merged), text);
});

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "keys.mjs");
const cli = (...args) => {
  const r = spawnSync("node", [CLI, ...args], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
};
const scratch = () => mkdtempSync(join(tmpdir(), "pb-keys-"));
const TEXT = `${JSON.stringify(OWNER, null, 2)}\n`;
const FOUR = `${JSON.stringify(OWNER, null, 4)}\n`;
const TABS = `${JSON.stringify(OWNER, null, "\t")}\n`;

test("cli merge: a copy goes to the backup folder before the write", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json"), b = join(d, "backup");
    writeFileSync(f, TEXT);
    assert.equal(cli("merge", f, b).code, 0);
    assert.equal(readFileSync(join(b, "keys.json"), "utf8"), TEXT);
    assert.deepEqual(JSON.parse(readFileSync(f, "utf8"))[NAME], SECTION);
    assert.ok(!existsSync(`${f}.patchbay-tmp`));
  } finally { rmSync(d, { recursive: true }); }
});

test("cli merge with the section in place: no write, no backup", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json"), b = join(d, "backup");
    const merged = formatKeys(mergeKeys(OWNER, SECTION), TEXT);
    writeFileSync(f, merged);
    const before = statSync(f).mtimeMs;
    const r = cli("merge", f, b);
    assert.equal(r.code, 0);
    assert.match(r.out, /already in place/);
    assert.equal(readFileSync(f, "utf8"), merged);
    assert.equal(statSync(f).mtimeMs, before);
    assert.ok(!existsSync(b));
  } finally { rmSync(d, { recursive: true }); }
});

test("cli: a missing keys.json is left alone and is not created", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json");
    for (const args of [["merge", f, join(d, "b")], ["remove", f, join(d, "b")]]) {
      const r = cli(...args);
      assert.equal(r.code, 0);
      assert.match(r.out, /does not exist/);
      assert.ok(!existsSync(f));
    }
    assert.equal(cli("check", f).code, 3);
  } finally { rmSync(d, { recursive: true }); }
});

test("cli: an invalid keys.json is left alone with exit 1, check says so too", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json"), b = join(d, "b");
    writeFileSync(f, "{ not json");
    for (const args of [["check", f], ["merge", f, b], ["remove", f, b]]) {
      const r = cli(...args);
      assert.equal(r.code, 1, args[0]);
      assert.match(r.out, /not valid JSON/);
    }
    writeFileSync(f, "[1]");
    assert.equal(cli("check", f).code, 1);
    assert.equal(readFileSync(f, "utf8"), "[1]");
    assert.ok(!existsSync(b));
  } finally { rmSync(d, { recursive: true }); }
});

test("cli remove with no section: nothing to remove, no write, no backup, in any indent", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json"), b = join(d, "backup");
    for (const text of [TEXT, FOUR, TABS]) {
      writeFileSync(f, text);
      const before = statSync(f).mtimeMs;
      const r = cli("remove", f, b);
      assert.equal(r.code, 0);
      assert.match(r.out, /nothing to remove/);
      assert.equal(readFileSync(f, "utf8"), text);
      assert.equal(statSync(f).mtimeMs, before);
      assert.ok(!existsSync(b));
    }
    assert.equal(cli("check", f).code, 0);
  } finally { rmSync(d, { recursive: true }); }
});

test("cli remove needs a backup folder, like merge", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json");
    writeFileSync(f, formatKeys(mergeKeys(OWNER, SECTION), TEXT));
    assert.equal(cli("remove", f).code, 2);
    assert.ok(Object.hasOwn(JSON.parse(readFileSync(f, "utf8")), NAME), "not removed without a backup");
  } finally { rmSync(d, { recursive: true }); }
});

test("cli: an unknown command, no keys.json, or merge or remove with no backup folder: the usage line and exit 2", () => {
  const d = scratch();
  try {
    const f = join(d, "keys.json");
    writeFileSync(f, TEXT);
    for (const args of [[], ["move", f, d], ["merge"], ["merge", f], ["remove", f], ["check"]]) {
      const r = cli(...args);
      assert.equal(r.code, 2, args.join(" "));
      assert.match(r.out, /^usage: keys\.mjs merge <keys\.json> <backup-dir> \| remove <keys\.json> <backup-dir> \| check <keys\.json>\n$/, args.join(" "));
    }
    assert.equal(readFileSync(f, "utf8"), TEXT, "left alone");
    assert.equal(cli("check", f).code, 0, "check needs no backup folder");
  } finally { rmSync(d, { recursive: true }); }
});

test("cli merge then remove: the same bytes back for 2 spaces, 4 spaces and tabs; remove backs up first", () => {
  for (const text of [TEXT, FOUR, TABS, FOUR.trimEnd()]) {
    const d = scratch();
    try {
      const f = join(d, "keys.json");
      writeFileSync(f, text);
      assert.equal(cli("merge", f, join(d, "b1")).code, 0);
      const merged = readFileSync(f, "utf8");
      assert.notEqual(merged, text);
      assert.deepEqual(JSON.parse(merged)[NAME], SECTION);
      const r = cli("remove", f, join(d, "b2"));
      assert.equal(r.code, 0);
      assert.match(r.out, /removed/);
      assert.equal(readFileSync(join(d, "b2", "keys.json"), "utf8"), merged, "the backup holds what was there");
      assert.equal(readFileSync(f, "utf8"), text);
      assert.ok(!existsSync(`${f}.patchbay-tmp`));
    } finally { rmSync(d, { recursive: true }); }
  }
});

test("install.sh's warning names every key of the section", () => {
  const sh = readFileSync(new URL("../scripts/install.sh", import.meta.url), "utf8");
  const line = sh.split("\n").find((l) => l.includes("were NOT installed"));
  const glyph = (k) => k.replace("cmd-", "⌘").replace("shift-", "⇧").toUpperCase();
  for (const k of Object.keys(SECTION)) assert.ok(line.includes(glyph(k)), k);
});

test("the footer's History hint names the key bound to patchbay.history, in both languages", async () => {
  const { t } = await import("../mods/patchbay/lib/i18n.js");
  const key = Object.keys(SECTION).find((k) => SECTION[k] === "patchbay.history");
  const glyph = key.replace("cmd-", "⌘").replace("shift-", "⇧").toUpperCase();
  for (const lang of ["ru", "en"]) assert.equal(t(lang, "history.key"), glyph, lang);
});

test("the Sessions key: cmd-shift-j runs patchbay.sessions, and sessions.key names it in both languages", async () => {
  const { t } = await import("../mods/patchbay/lib/i18n.js");
  assert.equal(SECTION["cmd-shift-j"], "patchbay.sessions");
  for (const lang of ["ru", "en"]) assert.equal(t(lang, "sessions.key"), "⌘⇧J", lang);
});

test("Search everywhere: cmd-shift-f runs patchbay.find, cmd-k keeps patchbay.jump (Search on Sessions)", () => {
  assert.equal(SECTION["cmd-shift-f"], "patchbay.find");
  assert.equal(SECTION["cmd-k"], "patchbay.jump");
});
