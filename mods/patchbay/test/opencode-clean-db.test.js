import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./stubs/hooks.mjs";
import { H, resetHost } from "./stubs/ui.mjs";

const { opencodeCandidates, opencodePage } = await import("../io/history-opencode.js");
const { sessionIdLookup } = await import("../io/session-id.js");
const SCHEMA = readFileSync(new URL("./fixtures/opencode-clean.sql", import.meta.url), "utf8");

function cleanHome(t) {
  const home = mkdtempSync(join(tmpdir(), "pb-oc-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  execFileSync("mkdir", ["-p", join(home, ".local/share/opencode")]);
  execFileSync("sqlite3", [join(home, ".local/share/opencode/opencode.db")], { input: SCHEMA });
  return home;
}

const real = (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
  catch (error) { return { code: error.status ?? 1, stdout: "", stderr: String(error.stderr) }; }
};

test("a database made by a clean OpenCode has no session table: history still finds and shows the conversation", async (t) => {
  resetHost();
  H.home = cleanHome(t);
  const run = async (command, args) => real(command, args);
  const logs = await opencodeCandidates(["shelves"], [], run);
  assert.deepEqual(logs.map((l) => [l.id, l.inText]), [["ses_clean1", true]]);
  const page = await opencodePage(logs, ["twelve"], run);
  assert.equal(page.convs[0].title, "Count the shelves");
  assert.deepEqual(page.convs[0].last.map((turn) => [turn.who, turn.text]), [["you", "Count the shelves"], ["agent", "There are twelve shelves."]]);
});

test("its session id is found without the old table", async (t) => {
  resetHost();
  H.home = cleanHome(t);
  H.exec = (command, args) => (command === "env" ? { code: 0, stdout: "Thu Jan  1 00:00:00 1970", stderr: "" } : real(command, args));
  assert.equal(await sessionIdLookup({ pid: 1, agent: "opencode", address: "t1", cwd: "/w/site" }), "ses_clean1");
});
