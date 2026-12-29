import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./stubs/hooks.mjs";
import { H, resetHost } from "./stubs/ui.mjs";

const { sessionIdLookup } = await import("../io/session-id.js");

const COLUMNS = "id TEXT, directory TEXT, parent_id TEXT, time_updated INTEGER";

const real = (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
  catch (error) { return { code: error.status ?? 1, stdout: "", stderr: String(error.stderr) }; }
};

async function found(t, sql) {
  const home = mkdtempSync(join(tmpdir(), "pb-oc-two-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, ".local/share/opencode"), { recursive: true });
  execFileSync("sqlite3", [join(home, ".local/share/opencode/opencode.db")], { input: sql });
  resetHost();
  H.home = home;
  H.exec = (command, args) => (command === "env" ? { code: 0, stdout: "Thu Jan  1 00:00:00 1970", stderr: "" } : real(command, args));
  return sessionIdLookup({ pid: 1, agent: "opencode", address: "t1", cwd: "/work" });
}

const both = (v2 = COLUMNS, v1 = COLUMNS) => `CREATE TABLE session_v2 (${v2}); CREATE TABLE session (${v1});`;
const row = (table, id, at = 9e12, directory = "/work") => `INSERT INTO ${table} (id, directory, time_updated) VALUES ('${id}', '${directory}', ${at});`;

test("a session the new table knows is judged by it alone", async (t) => {
  const child = "INSERT INTO session_v2 VALUES ('ses_child', '/work', 'ses_parent', 9e12);";
  assert.equal(await found(t, both() + child + row("session", "ses_child")), null);
});

test("when the new table cannot be read, the old table's only row is not taken as the only candidate", async (t) => {
  assert.equal(await found(t, both("id TEXT") + row("session", "ses_lone")), null);
});

test("when the old table cannot be read, the new table's only row is not taken as the only candidate", async (t) => {
  assert.equal(await found(t, both(COLUMNS, "id TEXT") + row("session_v2", "ses_lone")), null);
});

test("a database with only the old table still finds its session", async (t) => {
  assert.equal(await found(t, `CREATE TABLE session (${COLUMNS});${  row("session", "ses_only")}`), "ses_only");
});
