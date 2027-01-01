import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "./stubs/hooks.mjs";
import { H, resetHost } from "./stubs/ui.mjs";
import { coordinatorPermits, permitsFor, PERMITS_FILE } from "../lib/coordinator-permits.js";
import { coordinatorFiles } from "../lib/coordinator.js";

const { writeCoordinatorFiles } = await import("../io/coordinator.js");
const WORLD = { id: "w", projects: [{ folder: "/w/site", repos: ["/w/api"], worktreeRoots: ["/w/trees"] }, { folder: "" }] };
const rules = () => JSON.parse(coordinatorPermits(WORLD, "/h/.herdr/coordinators/w", "/h")).permissions;
const starts = (list, command) => list.some((rule) => rule === `Bash(${command})` || rule === `Bash(${command} *)`);

test("without asking: the coordinator's own commands, reading and messaging terminals, reading its world, writing in its folder", () => {
  const { allow } = rules();
  for (const name of ["state", "start", "wake", "close", "ask", "report", "beside", "idea"]) assert.ok(starts(allow, `patchbay-${name}`), name);
  for (const command of ["hc read", "hc get", "hc send", "git -C /w/site log", "git -C /w/api show"]) assert.ok(starts(allow, command), command);
  assert.ok(allow.includes("Read(//w/trees/**)") && allow.includes("Edit(//h/.herdr/coordinators/w/**)"));
  assert.equal(allow.filter((rule) => rule.startsWith("Edit(")).length, 1);
});

test("asked even where the person's own settings allow everything", () => {
  const { ask, allow } = rules();
  for (const command of ["patchbay-secret", "patchbay-unblock", "hc keys", "git push", "rm"]) {
    assert.ok(starts(ask, command), command);
    assert.ok(!starts(allow, command), command);
  }
  assert.ok(ask.includes("Bash(hc send *--force*)") && ask.includes("Bash(git *--output*)"));
});

test("the coordinator cannot widen its own list: its settings are never edited, and a command naming them is asked", () => {
  const { deny, ask } = rules();
  assert.deepEqual(deny, ["Edit(//h/.herdr/coordinators/w/.claude/**)"]);
  assert.ok(ask.includes("Bash(*.claude*)"));
});

test("the list is written for a person whose agents ask, and never for full access", () => {
  assert.equal(permitsFor("full", WORLD, "/c"), null);
  assert.ok(permitsFor("ask", WORLD, "/c", "/h"));
  assert.deepEqual(Object.keys(coordinatorFiles("W", undefined, undefined, null)), ["AGENTS.md", "CLAUDE.md"]);
  assert.ok(PERMITS_FILE in coordinatorFiles("W", undefined, undefined, permitsFor("ask", WORLD, "/c", "/h")));
});

test("it lands in the coordinator's folder only, and full access takes our own list away again", async (t) => {
  resetHost();
  H.exec = (command, args) => {
    execFileSync(command, args);
    return { code: 0, stdout: "", stderr: "" };
  };
  const folder = mkdtempSync(join(tmpdir(), "pb-permits-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const notes = { path: "notes/index.md", text: "# Notebook\n" };
  const file = join(folder, PERMITS_FILE);
  assert.deepEqual(await writeCoordinatorFiles(folder, { [PERMITS_FILE]: coordinatorPermits(WORLD, folder, "/h") }, notes), { ok: true });
  assert.ok(JSON.parse(readFileSync(file, "utf8")).permissions.allow.length > 0);
  assert.deepEqual(await writeCoordinatorFiles(folder, {}, notes, PERMITS_FILE), { ok: true });
  assert.equal(existsSync(file), false);
});

test("a settings file the person wrote or edited is theirs: neither rewritten under Ask nor removed under Full access", async (t) => {
  resetHost();
  H.exec = (command, args) => ({ code: 0, stderr: "", stdout: execFileSync(command, args, { encoding: "utf8" }) });
  const folder = mkdtempSync(join(tmpdir(), "pb-permits-own-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const notes = { path: "notes/index.md", text: "# Notebook\n" };
  const file = join(folder, PERMITS_FILE);
  const write = (text) => writeCoordinatorFiles(folder, text ? { [PERMITS_FILE]: text } : {}, notes, text ? "" : PERMITS_FILE);
  const first = coordinatorPermits(WORLD, folder, "/h"), second = coordinatorPermits({ id: "w", projects: [] }, folder);

  const own = '{"permissions":{"allow":["Bash(patchbay-state)","Bash(make *)"]}}\n';
  mkdirSync(join(folder, ".claude"), { recursive: true });
  writeFileSync(file, own);
  assert.deepEqual(await write(first), { ok: true, kept: true });
  assert.equal(readFileSync(file, "utf8"), own);
  assert.deepEqual(await write(null), { ok: true });
  assert.equal(readFileSync(file, "utf8"), own);

  rmSync(file);
  await write(first);
  await write(second);
  assert.equal(readFileSync(file, "utf8"), second, "our own untouched file follows the world");
  writeFileSync(file, second.replace('"deny"', '"mine": true, "deny"'));
  await write(first);
  await write(null);
  assert.ok(readFileSync(file, "utf8").includes('"mine": true'));
});

test("a closed note goes to the archive without asking; a move that could reach outside the notebook is asked", () => {
  const { allow, ask } = rules();
  assert.ok(allow.includes("Bash(mv -n notes/* notes/archive/)"));
  for (const rule of ["Bash(mv *..*)", "Bash(mv * /*)", "Bash(mv *~*)", "Bash(mv *$*)"]) assert.ok(ask.includes(rule), rule);
});

test("git diff compares any two files of the disk when they lie outside the repository, so only forms that take no path run without asking", () => {
  const { allow, ask } = rules();
  const diffs = allow.filter((rule) => rule.startsWith("Bash(git -C /w/site diff"));
  assert.deepEqual(diffs, ["diff", "diff --stat", "diff HEAD", "diff HEAD --stat", "diff --cached", "diff --cached --stat"]
    .map((form) => `Bash(git -C /w/site ${form})`));
  assert.ok(ask.includes("Bash(git *--no-index*)"));
});
