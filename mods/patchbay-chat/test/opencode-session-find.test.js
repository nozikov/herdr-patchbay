import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { find, choices } from "../agents/opencode/sessions.js";

test("session discovery never guesses between two conversations active in the same folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-find-")), db = join(dir, "oc.db");
  const sql = String.raw`
import sqlite3, sys, time
c = sqlite3.connect(sys.argv[1])
c.executescript("""
CREATE TABLE session_v2 (id TEXT, directory TEXT, parent_id TEXT, time_updated INTEGER);
CREATE TABLE session (id TEXT, directory TEXT, parent_id TEXT, time_updated INTEGER);
""")
c.execute("INSERT INTO session_v2 VALUES (?,?,NULL,?)", ("ses_first", "/work", int(time.time()*1000)+1000))
c.commit()
`;
  try {
    assert.equal(spawnSync("python3", ["-I", "-c", sql, db]).status, 0);
    const locate = () => spawnSync("sh", ["-c", find, "chat", String(process.pid), "/work"], {
      encoding: "utf8", env: { ...process.env, OPENCODE_DB: db } });
    assert.equal(locate().stdout.trim(), "id:ses_first");
    const add = "import sqlite3,sys,time; c=sqlite3.connect(sys.argv[1]); c.execute('INSERT INTO session_v2 VALUES (?,?,NULL,?)', ('ses_second','/work',int(time.time()*1000)+2000)); c.commit()";
    assert.equal(spawnSync("python3", ["-I", "-c", add, db]).status, 0);
    assert.equal(locate().stdout.trim(), "");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

function database(t, script) {
  const dir = mkdtempSync(join(tmpdir(), "pb-oc-two-")), db = join(dir, "oc.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sql = `import sqlite3, sys, time\nnow = int(time.time()*1000)+1000\nc = sqlite3.connect(sys.argv[1])\n${script}\nc.commit()\n`;
  assert.equal(spawnSync("python3", ["-I", "-c", sql, db]).status, 0);
  return db;
}

const locate = (db) => spawnSync("sh", ["-c", find, "chat", String(process.pid), "/work"], {
  encoding: "utf8", env: { ...process.env, OPENCODE_DB: db } }).stdout.trim();

const COLUMNS = "id TEXT, directory TEXT, parent_id TEXT, time_updated INTEGER, title TEXT, time_archived INTEGER";
const both = (v2 = COLUMNS, v1 = COLUMNS) => `c.execute("CREATE TABLE session_v2 (${v2})")\nc.execute("CREATE TABLE session (${v1})")\n`;
const row = (table, id, archived = "None", directory = "/work") =>
  `c.execute("INSERT INTO ${table} (id, directory, time_updated, title, time_archived) VALUES (?,?,?,?,?)", ("${id}", "${directory}", now, "t", ${archived}))\n`;

test("a conversation archived in the new table does not come back from the old one", async (t) => {
  const db = database(t, both() + row("session_v2", "ses_gone", "now") + row("session", "ses_gone") + row("session", "ses_old"));
  const real = async (command, args) => spawnSync(command, args, { encoding: "utf8", env: { ...process.env, OPENCODE_DB: db } });
  assert.deepEqual((await choices("/work", real)).map((c) => c.id), ["ses_old"]);
});

test("a session the new table knows is judged by it alone", (t) => {
  const db = database(t, both() + row("session_v2", "ses_moved", "None", "/elsewhere") + row("session", "ses_moved"));
  assert.equal(locate(db), "");
});

for (const [broken, schema, kept] of [["new", both("id TEXT"), "session"], ["old", both(COLUMNS, "id TEXT"), "session_v2"]]) {
  test(`when the ${broken} table cannot be read, the other table's only row is not taken as the only candidate`, (t) => {
    assert.equal(locate(database(t, schema + row(kept, "ses_lone"))), "");
  });
}

test("a database with only the old table still finds its session", (t) => {
  assert.equal(locate(database(t, `c.execute("CREATE TABLE session (${COLUMNS})")\n${  row("session", "ses_only")}`)), "id:ses_only");
});

test("a database with only the new table still finds its session", (t) => {
  assert.equal(locate(database(t, `c.execute("CREATE TABLE session_v2 (${COLUMNS})")\n${  row("session_v2", "ses_only")}`)), "id:ses_only");
});
