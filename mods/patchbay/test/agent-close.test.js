import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile, readFile, realpath, access } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";
import { parseAsks } from "../lib/owner-asks.js";
import { askedRefusal, closeRefusal, closeTarget } from "../lib/session-close.js";
const { default: Patchbay } = await import("../main.js");
const { SESSIONS_BOARD, FINISH_DONE, BLOCKS_KNOWN } = await import("../roles/shared.js");
const { makeAskFolders, asksDir, answersDir } = await import("../io/agent-asks.js");

const execFileP = promisify(execFile);
const PARENT = { id: "parent", name: "Parent", address: "t1", tab: "tab1", worldId: "fw", projectId: "p" };
const CHILD = { id: "child", name: "Child", address: "t2", tab: "tab2", worldId: "fw", projectId: "p", startedFrom: "parent" };
const cx = { async sleep() {} };
const jobs = [];
const spawning = { ...cx, spawn: (f) => { jobs.push(f(spawning)); } };
let dir, repo, wt, view;
const board = (cards) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards }; };
const ask = (ref = "child", terminal = "t1") => ({ terminal, cwd: repo, args: { session: ref } });

async function git(args) {
  try { return { code: 0, ...await execFileP("git", args, { encoding: "utf8" }) }; }
  catch (error) { return { code: error.code ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? String(error) }; }
}

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "pb-agent-close-")));
  repo = join(dir, "repo"); wt = join(dir, "worktrees", "child");
  for (const args of [["init", "-b", "main", repo], ["-C", repo, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "initial"],
    ["-C", repo, "worktree", "add", "-b", "child", wt]]) {
    const result = await git(args);
    assert.equal(result.code, 0, result.stderr);
  }
  resetHost({ appHome: dir, terminals: [{ address: "t1", state: "live" }, { address: "t2", state: "live" }] });
  H.exec = async (command, args) => {
    if (command === "git") return git(args);
    if (command === "mv") return { code: 0, ...await execFileP(command, args, { encoding: "utf8" }) };
    throw new Error(`Unexpected command ${command}`);
  };
  H.onRun = () => { H.terminals = H.terminals.filter((term) => term.address !== "t2"); };
  view = Object.assign(Object.create(Patchbay.prototype), { knownKeys: new Set(), keysStart: Date.now(),
    config: parseConfig(JSON.stringify({ version: 1, language: "en", worlds: [
      { id: "fw", projects: [{ id: "p", folder: repo, worktreeRoots: [join(dir, "worktrees")] }] },
    ] }), dir) });
  board([PARENT, { ...CHILD, dir: wt }]);
  view.ownerAsks = parseAsks(null);
});
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

test("only the starter can close a live child, including sessions with no recorded starter", () => {
  for (const startedFrom of ["other", undefined]) {
    assert.deepEqual(closeTarget([{ ...CHILD, startedFrom }], PARENT, "child"),
      { error: "\"Child\" was not started by you; only its starter or the world's coordinator can close it." });
  }
});

test("ambiguous names and unknown or other-world sessions never pick a target", () => {
  assert.deepEqual(closeTarget([CHILD, { ...CHILD, id: "second", address: "t3" }], PARENT, "Child"),
    { error: 'Two sessions are named "Child"; use the terminal address from patchbay-state.' });
  for (const card of [{ ...CHILD, worldId: "other" }, { ...CHILD, closed: true }, { ...CHILD, address: null }]) {
    assert.deepEqual(closeTarget([card], PARENT, "child"), { error: 'No live session "child" in your world.' });
  }
  assert.deepEqual(closeTarget([CHILD], PARENT, "missing"), { error: 'No live session "missing" in your world.' });
});

test("the coordinator of a world closes any live session of its world: its starts, one restarted, a start whose record was lost and the owner's own", () => {
  const coordinator = { id: "new-coordinator", name: "Coordinator", address: "t9", worldId: "fw", coordinates: "fw" };
  for (const origin of [{ startedBy: "fw", startedFrom: "old-coordinator" }, { startedBy: "fw", startedFrom: "parent" }, {}, { startedBy: "other" }]) {
    const card = { ...CHILD, startedBy: undefined, startedFrom: undefined, ...origin };
    assert.deepEqual(closeTarget([card], coordinator, "child"), { card });
  }
});

test("the coordinator does not reach another world's sessions or a coordinator, and an ordinary session closes only its own children", () => {
  const coordinator = { id: "new-coordinator", name: "Coordinator", address: "t9", worldId: "fw", coordinates: "fw" };
  assert.deepEqual(closeTarget([{ ...CHILD, worldId: "other", startedBy: "other" }], coordinator, "child"),
    { error: 'No live session "child" in your world.' });
  assert.deepEqual(closeTarget([coordinator], coordinator, "t9"),
    { error: '"Coordinator" was not started by you; only its starter or the world\'s coordinator can close it.' });
  for (const origin of [{ startedBy: "fw", startedFrom: undefined }, { startedBy: undefined, startedFrom: undefined }]) {
    assert.deepEqual(closeTarget([{ ...CHILD, ...origin }], PARENT, "child"),
      { error: '"Child" was not started by you; only its starter or the world\'s coordinator can close it.' });
  }
});

test("id, address and exact name resolve a live child", () => {
  for (const ref of ["child", "t2", "Child"]) assert.deepEqual(closeTarget([CHILD], PARENT, ref), { card: CHILD });
});

test("a clean child closes its confirmed tab, removes the worktree and archives through Delete's signal", async () => {
  const answer = await view.closeResult(ask(), cx);
  assert.deepEqual(answer, { ok: true, text: `Closed "Child"; worktree ${wt} removed.` });
  assert.deepEqual(H.runs, [["tab.close", { id: "tab2", confirmed: true }]]);
  await assert.rejects(access(wt));
  assert.equal(H.shared[FINISH_DONE].id, "child");
  assert.equal((await git(["-C", repo, "branch", "--list", "child"])).stdout, "");
});

test("uncommitted work refuses before closing or removing the child", async () => {
  await writeFile(join(wt, "uncommitted.txt"), "keep");
  const answer = await view.closeResult(ask(), cx);
  assert.equal(answer.ok, false);
  assert.equal(answer.error, [`"Child" stays open: its worktree ${wt} holds something to lose.`,
    "- Uncommitted files: 1. Commit them, or delete what is not needed."].join("\n"));
  assert.deepEqual(H.runs, []);
  assert.equal(await readFile(join(wt, "uncommitted.txt"), "utf8"), "keep");
  assert.equal(H.shared[FINISH_DONE], undefined);
});

async function mustGit(args) {
  const result = await git(args);
  assert.equal(result.code, 0, result.stderr);
  return result.stdout;
}

const AS_TEST = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];

async function squashedOnServer() {
  const origin = join(dir, "origin.git"), hub = join(dir, "hub");
  for (const args of [["init", "--bare", "-b", "main", origin], ["-C", repo, "remote", "add", "origin", origin],
    ["-C", repo, "push", "-u", "origin", "main"], ["-C", repo, "remote", "set-head", "origin", "main"]]) await mustGit(args);
  await writeFile(join(wt, "work.txt"), "work");
  for (const args of [["-C", wt, "add", "-A"], ["-C", wt, ...AS_TEST, "commit", "-m", "work"], ["-C", wt, "push", "origin", "child"],
    ["clone", origin, hub], ["-C", hub, "merge", "--squash", "origin/child"], ["-C", hub, ...AS_TEST, "commit", "-m", "child (#1)"],
    ["-C", hub, ...AS_TEST, "commit", "--allow-empty", "-m", "later"], ["-C", hub, "push", "origin", "main"],
    ["-C", hub, "push", "origin", "--delete", "child"]]) await mustGit(args);
}

test("a child whose pull request was squashed on the server closes, though the local copy of the base has not seen the merge yet", async () => {
  await squashedOnServer();
  assert.deepEqual(await view.closeResult(ask(), cx), { ok: true, text: `Closed "Child"; worktree ${wt} removed.` });
  await assert.rejects(access(wt));
  assert.equal(await mustGit(["-C", repo, "branch", "--list", "child"]), "");
});

async function sentThenChangedOnServer() {
  const origin = join(dir, "origin.git"), hub = join(dir, "hub");
  await writeFile(join(repo, "work.txt"), "one\n");
  for (const args of [["init", "--bare", "-b", "main", origin], ["-C", repo, "remote", "add", "origin", origin],
    ["-C", repo, "add", "-A"], ["-C", repo, ...AS_TEST, "commit", "-m", "base"], ["-C", repo, "push", "-u", "origin", "main"],
    ["-C", repo, "remote", "set-head", "origin", "main"], ["-C", wt, "reset", "--hard", "main"]]) await mustGit(args);
  await writeFile(join(wt, "work.txt"), "two\n");
  for (const args of [["-C", wt, ...AS_TEST, "commit", "-am", "work"], ["-C", wt, "push", "origin", "child"],
    ["clone", origin, hub], ["-C", hub, "checkout", "child"]]) await mustGit(args);
  await writeFile(join(hub, "work.txt"), "three\n");
  for (const args of [["-C", hub, ...AS_TEST, "commit", "-am", "added on the server"], ["-C", hub, "push", "origin", "child"]]) await mustGit(args);
  return hub;
}

test("a child whose pull request got another commit on the server before it was squashed closes, and stays open until that merge", async () => {
  const hub = await sentThenChangedOnServer();
  const early = await view.closeResult(ask(), cx);
  assert.equal(early.ok, false);
  const lines = early.error.split("\n");
  assert.equal(lines.length, 2, early.error);
  assert.match(lines[1], /^- The branch's work was not found in main\. .*pull request/);
  assert.deepEqual(H.runs, []);
  for (const args of [["-C", hub, "checkout", "main"], ["-C", hub, "merge", "--squash", "child"], ["-C", hub, ...AS_TEST, "commit", "-m", "child (#1)"],
    ["-C", hub, "push", "origin", "main"]]) await mustGit(args);
  assert.deepEqual(await view.closeResult(ask(), cx), { ok: true, text: `Closed "Child"; worktree ${wt} removed.` });
  await assert.rejects(access(wt));
});

test("the refusal names every loss in the owner's language, says when only the folder is left, and what git could not tell", () => {
  const info = { path: "/w/child", facts: [{ kind: "clean" }, { kind: "unpushed", n: 2 }, { kind: "unmerged", into: "main" }] };
  const ru = closeRefusal("ru", "Child", info, false).split("\n");
  assert.equal(ru.length, 3);
  assert.ok(ru[0].includes("/w/child") && ru[1].includes("2") && ru[2].includes("main"), ru.join("\n"));
  const unknown = { path: "/w/child", facts: [{ kind: "unknown", check: "status" }] };
  assert.deepEqual(closeRefusal("en", "Child", unknown, true).split("\n"), ['"Child" is closed, but its worktree /w/child stays: it holds something to lose.',
    `- ${t("en", "wt.fact.unknown.status")} Run git status there, then close again.`]);
});

test("a child whose worktree folder is already gone has nothing to lose there: it closes, and git forgets the stale worktree", async () => {
  await rm(wt, { recursive: true, force: true });
  assert.deepEqual(await view.closeResult(ask(), cx),
    { ok: true, text: `Closed "Child"; ${wt} is not a git worktree any more, so nothing was removed there.` });
  assert.deepEqual(H.runs, [["tab.close", { id: "tab2", confirmed: true }]]);
  assert.equal(H.shared[FINISH_DONE].id, "child");
  assert.ok(!(await mustGit(["-C", repo, "worktree", "list", "--porcelain"])).includes(wt));
});

test("a child whose folder is there but is no repository closes, and the folder keeps its files", async () => {
  await rm(join(wt, ".git"));
  await writeFile(join(wt, "notes.txt"), "keep");
  const answer = await view.closeResult(ask(), cx);
  assert.equal(answer.ok, true, answer.error);
  assert.deepEqual(H.runs, [["tab.close", { id: "tab2", confirmed: true }]]);
  assert.equal(await readFile(join(wt, "notes.txt"), "utf8"), "keep");
});

test("a folder git could not be asked about is not a folder that is gone: the child stays open", async () => {
  H.exec = async () => { throw new Error("timeout"); };
  const answer = await view.closeResult(ask(), cx);
  assert.deepEqual([answer.ok, answer.error], [false, t("en", "wt.error.notRepo")]);
  assert.deepEqual(H.runs, []);
  assert.equal(H.shared[FINISH_DONE], undefined);
});

const coreSays = (state) => async (args) => ({ code: 0, stdout: JSON.stringify({ address: args[1], state }), stderr: "" });

test("the window's list of terminals may lag behind the core: a child the core says has ended is closed and its worktree removed in the same close", async () => {
  H.onRun = null;
  H.hcResult = coreSays("finished");
  assert.deepEqual(await view.closeResult(ask(), cx), { ok: true, text: `Closed "Child"; worktree ${wt} removed.` });
  assert.deepEqual(H.hcs[0], ["get", "t2", "--json"]);
  await assert.rejects(access(wt));
  assert.equal(H.shared[FINISH_DONE].id, "child");
});

test("a child whose agent really did not stop is refused and stays a live session, so the close can be asked again", async () => {
  H.onRun = null;
  H.hcResult = coreSays("live");
  const answer = await view.closeResult(ask(), cx);
  assert.deepEqual([answer.ok, answer.error], [false, t("en", "wt.error.alive")]);
  assert.equal(H.shared[FINISH_DONE], undefined, "not archived: the next patchbay-close still finds it");
  await access(wt);
  H.hcResult = coreSays("finished");
  assert.equal((await view.closeResult(ask(), cx)).ok, true);
  await assert.rejects(access(wt));
});

test("a child in the project folder only closes, with no git commands", async () => {
  board([PARENT, { ...CHILD, dir: repo }]);
  H.shared[BLOCKS_KNOWN] = { child: { at: 1 } };
  assert.deepEqual(await view.closeResult(ask(), cx), { ok: true, text: 'Closed "Child".' });
  assert.deepEqual(H.shared[BLOCKS_KNOWN], {}, "the closer is not told that the block is gone");
  assert.deepEqual(H.runs, [["tab.close", { id: "tab2", confirmed: true }]]);
  assert.deepEqual(H.execs, []);
  await access(repo);
});

test("a non-session cannot close by claiming a project folder", async () => {
  const answer = await view.closeResult(ask("child", "unknown"), cx);
  assert.equal(answer.ok, false);
  assert.deepEqual(H.runs, []);
  await access(wt);
});

test("close asks are dispatched and their answer is written", async () => {
  await makeAskFolders();
  const name = `${Date.now()}-123-00000001`;
  await writeFile(join(asksDir(), `${name}.json`), JSON.stringify({ ...ask(), kind: "close", until: Date.now() + 30000 }));
  await view.answerAgentAsks(spawning);
  await Promise.all(jobs);
  const answer = JSON.parse(await readFile(join(answersDir(), `${name}.json`), "utf8"));
  assert.equal(answer.ok, true, answer.error);
  await assert.rejects(access(wt));
});

test("closing answers later so the ask loop never waits for the agent to exit", async () => {
  await makeAskFolders();
  const name = `${Date.now()}-124-00000002`;
  const { ANSWER_LATER } = await import("../roles/agent-asks.js");
  assert.equal(view.closeAnswer(ask(), spawning, name), ANSWER_LATER);
  await Promise.all(jobs);
  assert.equal(JSON.parse(await readFile(join(answersDir(), `${name}.json`), "utf8")).ok, true);
});

test("a parent whose session id changes keeps its children, so it can still close them", async () => {
  const { relink } = await import("../lib/store.js");
  const store = relink({ records: { old: { name: "Parent" }, kid: { startedFrom: "old" }, other: { startedFrom: "else" } } }, "old", "new");
  assert.equal(store.records.kid.startedFrom, "new");
  assert.equal(store.records.other.startedFrom, "else");
});

test("two closes in quick succession both reach the sidebar's archive", async () => {
  const { finishDone } = await import("../roles/finish.js");
  const first = finishDone(null, "a", 1000);
  assert.deepEqual(finishDone(first, "b", 1500).ids, ["a", "b"]);
  assert.deepEqual(finishDone(first, "b", 5000).ids, ["b"]);
});

test("a session with a question on the owner's list is not closed; it says which one and what to do", async () => {
  const { putAsk, withdrawAsk } = await import("../lib/owner-asks.js");
  view.ownerAsks = putAsk(parseAsks(null), "fw", { text: "CSV or JSON?", to: "session", session: { id: "child", name: "Child", address: "t2" } }, 1).doc;
  const refused = await view.closeResult(ask(), spawning);
  assert.equal(refused.ok, false);
  assert.match(refused.error, /has not answered q1 "CSV or JSON\?"/);
  assert.doesNotMatch(refused.error, /--done/, "an ordinary session may not take questions off");
  assert.match(askedRefusal("Child", view.ownerAsks.worlds.fw.open, true), /patchbay-ask --done q1/);
  assert.equal(H.runs.length, 0);
  view.ownerAsks = withdrawAsk(view.ownerAsks, "fw", "q1").doc;
  assert.doesNotMatch((await view.closeResult(ask(), spawning)).error ?? "", /has not answered/);
});

test("a session whose answer is on its way is not closed, and nobody is told that the owner did not answer or to take it off", async () => {
  const { answerAsk, putAsk } = await import("../lib/owner-asks.js");
  const asked = putAsk(parseAsks(null), "fw", { text: "CSV or JSON?", to: "session", session: { id: "child", name: "Child", address: "t2" } }, 1).doc;
  view.ownerAsks = answerAsk(asked, "fw", "q1", "CSV", 2);
  const { ok, error } = await view.closeResult(ask(), spawning);
  assert.equal(ok, false);
  assert.match(error, /answer to q1[^]*on its way/);
  assert.doesNotMatch(error, /has not answered|--done/);
});

test("while the owner's questions are not read yet nothing is closed: the reply asks to try again", async () => {
  view.ownerAsks = null;
  view.loadOwnerAsks = async () => {};
  const { ok, error } = await view.closeResult(ask(), spawning);
  assert.equal(ok, false);
  assert.match(error, /not read[^]*again/);
  assert.equal(H.runs.length, 0);
});
