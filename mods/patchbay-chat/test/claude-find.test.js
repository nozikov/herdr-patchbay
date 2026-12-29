import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { adapterFor } = await import("../agents/index.js");
const NOW = "0a1b2c3d-5555-4222-8333-444455556666", BEFORE = "1a1b2c3d-5555-4222-8333-444455556666";

test("after /clear Claude's file names the old conversations too: the chat opens the one it is in now", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-find-"));
  try {
    const logs = join(home, ".claude/projects/-p");
    mkdirSync(logs, { recursive: true });
    mkdirSync(join(home, ".claude/sessions"));
    for (const id of [NOW, BEFORE]) writeFileSync(join(logs, `${id}.jsonl`), "{}\n");
    writeFileSync(join(home, ".claude/sessions/999999.json"),
      JSON.stringify({ pid: 999999, sessionId: NOW, cwd: "/p", formerNames: [{ name: "Before", until: 1, sessionId: BEFORE }] }));
    const found = execFileSync("sh", ["-c", adapterFor("claude").find, "chat", "999999", "/p"], { env: { ...process.env, HOME: home }, encoding: "utf8" });
    assert.equal(found.trim(), join(logs, `${NOW}.jsonl`));
  } finally { rmSync(home, { recursive: true, force: true }); }
});
