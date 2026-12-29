import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adapterFor } from "../agents/index.js";

const agy = adapterFor("antigravity");
const NAME = "conversation_summaries.db";
const [FIRST, SECOND] = ["1a1b2c3d-1111-4222-8333-444455556666", "2a1b2c3d-1111-4222-8333-444455556666"];
const CLOSED = [NAME];
const OPEN = [NAME, `${NAME}-shm`, `${NAME}-wal`];
const FILL = `
import sqlite3, sys
d = sqlite3.connect(sys.argv[1])
d.execute("PRAGMA journal_mode=WAL")
d.execute("CREATE TABLE conversation_summaries (conversation_id, title, workspace_uris, parent_conversation_id, last_modified_time)")
d.execute("INSERT INTO conversation_summaries VALUES (?, 'First', '[\\"file:///repo\\"]', '', '1')", (sys.argv[2],))
d.commit()
d.execute("PRAGMA wal_checkpoint(TRUNCATE)")
d.close()`;
const HOLD = `
import sqlite3, sys
d = sqlite3.connect(sys.argv[1])
d.execute("PRAGMA wal_autocheckpoint=0")
d.execute("INSERT INTO conversation_summaries VALUES (?, 'Second', '[\\"file:///repo\\"]', '', '2')", (sys.argv[2],))
d.commit()
print("ready", flush=True)
sys.stdin.read()`;

let home, root, base;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pb agy?#%-"));
  root = join(home, ".gemini/antigravity-cli");
  base = join(root, NAME);
  for (const id of [FIRST, SECOND]) {
    const logs = join(root, "brain", id, ".system_generated/logs");
    mkdirSync(logs, { recursive: true });
    writeFileSync(join(logs, "transcript_full.jsonl"), "");
  }
  const made = spawnSync("python3", ["-I", "-c", FILL, base, FIRST], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  for (const end of ["-wal", "-shm"]) rmSync(`${base}${end}`, { force: true });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

const run = async (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, HOME: home } });
const titles = async () => (await agy.choices("/repo", run)).map((r) => r.title);
const beside = () => readdirSync(root).filter((n) => n.startsWith(NAME)).sort();
const digest = () => createHash("sha256").update(readFileSync(base)).digest("hex");

test("the picker reads a base that agy has closed and leaves no file beside it", async () => {
  const before = digest();
  assert.deepEqual(await titles(), ["First"]);
  assert.deepEqual([beside(), digest()], [CLOSED, before]);
});

test("while agy has the base open the picker sees a conversation still only in the write-ahead log, and agy's files stay", async () => {
  const holder = spawn("python3", ["-I", "-c", HOLD, base, SECOND]);
  try {
    await new Promise((resolve, reject) => {
      holder.stdout.once("data", resolve);
      holder.once("close", () => reject(new Error("the writer ended early")));
    });
    assert.deepEqual(await titles(), ["Second", "First"]);
    assert.deepEqual(beside(), OPEN);
  } finally { holder.kill(); }
});
