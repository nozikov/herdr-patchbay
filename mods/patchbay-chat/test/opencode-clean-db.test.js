import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { find, choices } from "../agents/opencode/sessions.js";
import { SYNC } from "../agents/opencode/sync.js";

const SCHEMA = readFileSync(new URL("./fixtures/opencode-clean.sql", import.meta.url), "utf8");

function cleanDb(t) {
  const home = mkdtempSync(join(tmpdir(), "pb-oc-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const db = join(home, "opencode.db");
  execFileSync("sqlite3", [db], { input: SCHEMA.replace("1000, 2000", "1000, 9999999999999") });
  return { ...process.env, OPENCODE_DB: db, PATCHBAY_OPENCODE_LOGS: join(home, "logs") };
}

test("a database made by a clean OpenCode has no session table: the chat lists, binds and reads the conversation", async (t) => {
  const env = cleanDb(t);
  const run = async (command, args) => ({ stdout: execFileSync(command, args, { env, encoding: "utf8" }) });
  assert.deepEqual((await choices("/w/site", run)).map((r) => [r.id, r.title]), [["ses_clean1", "Count the shelves"]]);
  assert.equal((await run("sh", ["-c", find, "patchbay", String(process.pid), "/w/site"])).stdout.trim(), "id:ses_clean1");
  const log = execFileSync("python3", ["-I", "-c", SYNC, "ses_clean1"], { env, encoding: "utf8" }).trim();
  const said = readFileSync(log, "utf8");
  assert.ok(said.includes("Count the shelves") && said.includes("There are twelve shelves."));
});
