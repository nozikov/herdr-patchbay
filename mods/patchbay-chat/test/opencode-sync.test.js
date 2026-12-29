import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { SYNC } from "../agents/opencode/sync.js";

const SID = "ses_test1";

const BUILD = `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.executescript("""
CREATE TABLE session_v2 (id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE session (id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE session_message (id TEXT, session_id TEXT, type TEXT, time_created INTEGER, data TEXT);
CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, call_id TEXT, time_created INTEGER, data TEXT);
""")
db.execute("INSERT INTO session_v2 VALUES (?,?,?,?,?)", (sys.argv[2], "/Users/a/p", "ISBN lookup", 1000, 9000))
db.execute("INSERT INTO session_message VALUES (?,?,?,?,?)", ("m1", sys.argv[2], "user", 2000, json.dumps({"time": {"created": 2000}, "text": "Where is the ISBN table?"})))
db.execute("INSERT INTO session_message VALUES (?,?,?,?,?)", ("m2", sys.argv[2], "assistant", 3000, json.dumps({"time": {"created": 3000, "completed": 8000}, "model": {"id": "qwen4-max", "providerID": "opencode-go"}, "tokens": {"input": 10, "output": 20, "reasoning": 5}, "finish": "stop"})))
db.execute("INSERT INTO session_part VALUES (?,?,?,?,?,?,?)", ("m2", sys.argv[2], 0, "tool", "toolu_1", 4000, json.dumps({"type": "tool", "id": "toolu_1", "name": "shell", "state": {"status": "completed", "input": {"command": "rg ISBN"}, "content": [{"type": "text", "text": "schema.sql: BOOK_EDITIONS ISBN"}], "time": {"completed": 5000}}})))
db.execute("INSERT INTO session_part VALUES (?,?,?,?,?,?,?)", ("m2", sys.argv[2], 1, "text", None, 6000, json.dumps({"type": "text", "text": "The ISBN table is BOOK_EDITIONS."})))
db.commit()
db.close()
`;

const ADD_USER = `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute("INSERT INTO session_message VALUES (?,?,?,?,?)", ("m3", sys.argv[2], "user", 10000, json.dumps({"time": {"created": 10000}, "text": "And the city?"})))
db.execute("UPDATE session_v2 SET time_updated = 11000 WHERE id = ?", (sys.argv[2],))
db.commit()
db.close()
`;

test("the cache carries the session's selected model and effort even before another reply", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-model-"));
  try {
    const db = join(dir, "oc.db"), sync = join(dir, "sync.py");
    assert.equal(run(dir, BUILD, db, SID).status, 0);
    const setup = "import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); c.execute('ALTER TABLE session_v2 ADD COLUMN model TEXT'); c.execute('UPDATE session_v2 SET model = ?', (json.dumps({'id':'qwen4-max','providerID':'opencode-go','variant':'low'}),)); c.commit()";
    assert.equal(run(dir, setup, db).status, 0);
    writeFileSync(sync, SYNC);
    const call = () => spawnSync("python3", ["-I", sync, SID], { encoding: "utf8", env: { ...process.env,
      OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: join(dir, "logs") } });
    const r = call();
    assert.equal(r.status, 0, r.stderr);
    const path = r.stdout.trim();
    const records = () => readFileSync(path, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(records().at(-1).message, { role: "model", model: "opencode-go/qwen4-max", effort: "low" });
    const before = readFileSync(path, "utf8");
    call();
    assert.equal(readFileSync(path, "utf8"), before);
    const change = "import sqlite3,sys,json; c=sqlite3.connect(sys.argv[1]); c.execute('UPDATE session_v2 SET model = ?', (json.dumps({'id':'qwen4-max','providerID':'opencode-go','variant':'high'}),)); c.commit()";
    assert.equal(run(dir, change, db).status, 0);
    call();
    assert.equal(records().at(-1).message.effort, "high");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function run(dir, script, ...extra) {
  const py = join(dir, "script.py");
  writeFileSync(py, script);
  return spawnSync("python3", ["-I", py, ...extra], { encoding: "utf8" });
}

test("the sync materializes a v2 session as a pi-shaped JSONL cache, incrementally", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-sync-"));
  try {
    const db = join(dir, "oc.db");
    const logs = join(dir, "logs");
    const env = { ...process.env, OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: logs };
    const sync = join(dir, "sync.py");
    writeFileSync(sync, SYNC);
    const call = () => spawnSync("python3", ["-I", sync, SID], { encoding: "utf8", env });

    assert.equal(run(dir, BUILD, db, SID).status, 0);
    const first = call();
    assert.equal(first.status, 0, first.stderr);
    const cache = join(logs, `${SID}.jsonl`);
    assert.equal(first.stdout.trim(), cache);
    const recs = readFileSync(cache, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    assert.deepEqual(recs.map((r) => r.type), ["session", "message", "message", "message", "message", "session_info"]);
    assert.deepEqual([recs[0].id, recs[0].cwd], [SID, "/Users/a/p"]);
    assert.equal(recs[1].message.role, "user");
    assert.equal(recs[1].message.content[0].text, "Where is the ISBN table?");
    assert.equal(recs[2].message.content[0].type, "toolCall");
    assert.deepEqual([recs[2].message.content[0].name, recs[2].message.content[0].arguments.command], ["shell", "rg ISBN"]);
    assert.equal(recs[3].message.role, "toolResult");
    assert.equal(recs[3].payload.output, "schema.sql: BOOK_EDITIONS ISBN");
    assert.equal(recs[4].message.content[0].text, "The ISBN table is BOOK_EDITIONS.");
    assert.deepEqual([recs[4].message.model, recs[4].message.usage.totalTokens, recs[4].message.stopReason], ["opencode-go/qwen4-max", 35, "stop"]);
    assert.equal(recs[5].name, "ISBN lookup");

    const before = readFileSync(cache, "utf8");
    call();
    assert.equal(readFileSync(cache, "utf8"), before, "a second sync with no change appends nothing");

    assert.equal(run(dir, ADD_USER, db, SID).status, 0);
    call();
    const grown = readFileSync(cache, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(grown.length, recs.length + 1);
    assert.equal(grown.at(-1).message.content[0].text, "And the city?");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the sync prints nothing for a session that is not in the database", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-sync-"));
  try {
    const db = join(dir, "oc.db");
    assert.equal(run(dir, BUILD, db, SID).status, 0);
    const sync = join(dir, "sync.py");
    writeFileSync(sync, SYNC);
    const r = spawnSync("python3", ["-I", sync, "ses_missing"], { encoding: "utf8", env: { ...process.env, OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: join(dir, "logs") } });
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), "");
    assert.equal(existsSync(join(dir, "logs", "ses_missing.jsonl")), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("a legacy-only OpenCode database can still be read", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-legacy-"));
  try {
    const db = join(dir, "oc.db"), script = join(dir, "sync.py");
    const setup = String.raw`
import sqlite3, sys
c = sqlite3.connect(sys.argv[1])
c.executescript("""
CREATE TABLE session (id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE message (id TEXT, session_id TEXT, data TEXT);
CREATE TABLE part (id TEXT, session_id TEXT, message_id TEXT, time_created INTEGER, data TEXT);
INSERT INTO session VALUES ('ses_test1','/work','Legacy',1000,2000);
INSERT INTO message VALUES ('m1','ses_test1','{"role":"user"}');
INSERT INTO part VALUES ('p1','ses_test1','m1',2000,'{"type":"text","text":"hello"}');
""")
c.commit()
`;
    assert.equal(run(dir, setup, db).status, 0);
    writeFileSync(script, SYNC);
    const r = spawnSync("python3", ["-I", script, SID], { encoding: "utf8", env: { ...process.env,
      OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: join(dir, "logs") } });
    assert.equal(r.status, 0, r.stderr);
    const records = readFileSync(r.stdout.trim(), "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(records[1].message.content[0].text, "hello");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the sidebar and chat cannot write one session cache at the same time", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-lock-"));
  try {
    const db = join(dir, "oc.db"), script = join(dir, "sync.py");
    assert.equal(run(dir, BUILD, db, SID).status, 0);
    writeFileSync(script, SYNC);
    const driver = String.raw`
import fcntl, os, pathlib, subprocess, sys, time
folder = pathlib.Path(sys.argv[2]); folder.mkdir()
with (folder / "ses_test1.lock").open("a") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    child = subprocess.Popen([sys.executable, "-I", sys.argv[1], "ses_test1"], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    try:
        time.sleep(0.25)
        blocked = child.poll() is None and not (folder / "ses_test1.jsonl").exists()
    finally:
        fcntl.flock(lock, fcntl.LOCK_UN)
    out, err = child.communicate(timeout=5)
    assert child.returncode == 0, err.decode()
    assert blocked, "another writer's lock was ignored"
`;
    const r = spawnSync("python3", ["-I", "-c", driver, script, join(dir, "logs")], { encoding: "utf8",
      env: { ...process.env, OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: join(dir, "logs") } });
    assert.equal(r.status, 0, r.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const THOUGHTS = `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
part = lambda ordinal, at, text, done: db.execute("INSERT INTO session_part VALUES (?,?,?,?,?,?,?)", ("m2", sys.argv[2], ordinal, "reasoning", None, at,
    json.dumps({"type": "reasoning", "text": text, "time": {"created": at, **({"completed": done} if done else {})}})))
part(5, 3500, "I should look for the table.", 3900)
part(6, 3600, "", 3950)
part(7, 5500, "Still being writ", None)
db.commit()
`;
const THOUGHT_ENDS = `
import json, sqlite3, sys
db = sqlite3.connect(sys.argv[1])
db.execute("UPDATE session_part SET data = ? WHERE ordinal = 7", (json.dumps({"type": "reasoning", "text": "Still being written, now whole.", "time": {"created": 5500, "completed": 9500}}),))
db.commit()
`;
const LEGACY_THOUGHTS = String.raw`
import json, sqlite3, sys
c = sqlite3.connect(sys.argv[1])
c.executescript("""
CREATE TABLE session (id TEXT, directory TEXT, title TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE message (id TEXT, session_id TEXT, data TEXT);
CREATE TABLE part (id TEXT, session_id TEXT, message_id TEXT, time_created INTEGER, data TEXT);
INSERT INTO session VALUES ('ses_test1','/work','Legacy',1000,2000);
INSERT INTO message VALUES ('m1','ses_test1','{"role":"assistant"}');
INSERT INTO part VALUES ('p1','ses_test1','m1',2000,'{"type":"reasoning","text":"A first thought.","time":{"start":2000,"end":2500}}');
INSERT INTO part VALUES ('p2','ses_test1','m1',2600,'{"type":"reasoning","text":"Cut short","time":{"start":2600}}');
""")
c.commit()
`;

function synced(use) {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-thoughts-"));
  try {
    const db = join(dir, "oc.db"), sync = join(dir, "sync.py"), logs = join(dir, "logs");
    writeFileSync(sync, SYNC);
    const call = () => {
      const r = spawnSync("python3", ["-I", sync, SID], { encoding: "utf8", env: { ...process.env, OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: logs } });
      assert.equal(r.status, 0, r.stderr);
      return readFileSync(r.stdout.trim(), "utf8").trim().split("\n").map(JSON.parse);
    };
    use({ call, change: (script) => assert.equal(run(dir, script, db, SID).status, 0), cursor: join(logs, `${SID}.cursor.json`) });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const thoughtsIn = (recs) => recs.flatMap((r) => (Array.isArray(r.message?.content) ? r.message.content : [])).filter((b) => b.type === "thinking").map((b) => b.thinking);

test("the cache carries the model's thoughts in their place before the calls, once each, when they are finished", () => synced(({ call, change }) => {
  change(BUILD); change(THOUGHTS);
  const first = call();
  assert.deepEqual(thoughtsIn(first), ["I should look for the table."]);
  assert.deepEqual(first.slice(1, 4).map((r) => r.message.content[0].type), ["text", "thinking", "toolCall"]);
  assert.equal(call().length, first.length);
  change(THOUGHT_ENDS);
  assert.deepEqual(thoughtsIn(call()), ["I should look for the table.", "Still being written, now whole."]);
  assert.equal(call().length, first.length + 1);
}));

test("a cache written before thoughts were kept is written anew, so an old conversation shows them", () => synced(({ call, change, cursor }) => {
  change(BUILD); change(THOUGHTS);
  const whole = call(), state = JSON.parse(readFileSync(cursor, "utf8"));
  delete state.thought;
  writeFileSync(cursor, JSON.stringify(state));
  assert.deepEqual(call(), whole);
}));

test("a legacy database gives its finished thoughts too", () => synced(({ call, change }) => {
  change(LEGACY_THOUGHTS);
  assert.deepEqual(thoughtsIn(call()), ["A first thought."]);
  assert.deepEqual(thoughtsIn(call()), ["A first thought."]);
}));

test("a thought alone does not tell the sidebar that the turn has ended", () => synced(({ call, change }) => {
  change(BUILD); change(THOUGHTS);
  const thought = call().find((r) => r.message?.content?.[0]?.type === "thinking");
  assert.equal(["stop", "length", "error", "aborted"].includes(thought.message.stopReason), false);
  assert.equal(typeof thought.message.stopReason, "string");
}));
