import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import {
  parsePorcelain, mainRepoOf, baseOf, factsOf, branchState, inspect, removePlan, metaOf, busyIn, groupRows, repoFolders,
  protectedBranches, lossesOf, gitArgs, agentIn, endedInCore, coreStateArgs,
} from "../lib/worktrees.js";
import { archive, reviveArchived } from "../lib/store.js";
import { REPO, WT, WT2, PORCELAIN, R, fakeGit, hostGit } from "./worktree-fake-git.mjs";

test("parsePorcelain: the main worktree first (git lists it first), branches short, detached / locked / prunable marked", () => {
  const l = parsePorcelain(PORCELAIN);
  assert.deepEqual(l.map((e) => [e.path, e.branch, e.detached, e.locked, e.prunable]), [
    [REPO, "develop", false, false, false], [WT, "feat/x", false, false, false], [WT2, null, true, false, false],
    ["/wt/repo/locked", "l", false, true, false], ["/wt/repo/gone", "g", false, false, true]]);
  assert.deepEqual(parsePorcelain(""), []);
  assert.equal(parsePorcelain("worktree /a/\nbare\n")[0].path, "/a", "a trailing slash goes");
});

test("mainRepoOf: the folder holding .git; a common dir not named .git (a bare repo, a submodule's modules folder) gives null", () => {
  assert.equal(mainRepoOf(`${REPO}/.git\n`), REPO);
  assert.equal(mainRepoOf("/w/bare.git"), null);
  assert.equal(mainRepoOf(`${REPO}/.git/modules/sub`), null);
  assert.equal(mainRepoOf(".git"), null, "relative: no");
  assert.equal(mainRepoOf(""), null);
});

test("baseOf: origin's default branch (symbolic-ref gives origin/develop), else the main worktree's; ref is what merged-ness is asked against", () => {
  assert.deepEqual(baseOf("origin/develop\n", "main"), { name: "develop", ref: "origin/develop" });
  assert.deepEqual(baseOf(null, "main"), { name: "main", ref: "main" });
  assert.equal(baseOf("", null), null);
});

const B = { name: "develop", ref: "origin/develop" };

test("factsOf: clean / dirty, pushed / unpushed, merged / unmerged, busy; a failed check is an unknown loss", () => {
  assert.deepEqual(factsOf({ status: R(0, ""), unpushed: R(0, "0\n"), merged: R(0) }, B),
    [{ kind: "clean" }, { kind: "pushed" }, { kind: "merged", into: "develop" }]);
  assert.deepEqual(factsOf({ status: R(0, " M a\n?? b\n"), unpushed: R(0, "4\n"), merged: R(1) }, B, "Other"),
    [{ kind: "dirty", n: 2 }, { kind: "unpushed", n: 4 }, { kind: "unmerged", into: "develop" }, { kind: "busy", name: "Other" }]);
  const failed = factsOf({ status: R(128), unpushed: null, merged: R(128) }, B);
  assert.deepEqual(failed.map((f) => f.check), ["status", "push", "merge"]);
  assert.equal(lossesOf(failed).length, 3, "every unknown is a loss");
  assert.equal(factsOf({ status: R(0), unpushed: R(0, "0"), merged: null }, null)[2].kind, "unknown", "no base: merged-ness unknown");
  assert.equal(factsOf({ status: R(0), unpushed: R(0, "x"), merged: R(0) }, B)[1].kind, "unknown", "a count that is not a number");
});

test("branchState: on with nothing to lose; locked with work nowhere else; hidden when detached, busy or protected", () => {
  const entry = { path: WT, branch: "feat/x" };
  const clean = factsOf({ status: R(0), unpushed: R(0, "0"), merged: R(0) }, B);
  const dirty = factsOf({ status: R(0, " M a"), unpushed: R(0, "0"), merged: R(0) }, B);
  const none = new Set();
  assert.deepEqual(branchState({ entry, facts: clean, only: 0, protect: none }), { name: "feat/x", on: true, locked: false });
  assert.deepEqual(branchState({ entry, facts: dirty, only: 0, protect: none }), { name: "feat/x", on: false, locked: false }, "losses: off by default");
  assert.deepEqual(branchState({ entry, facts: dirty, only: 0, protect: none }, true), { name: "feat/x", on: true, locked: false }, "the owner may turn it on");
  assert.deepEqual(branchState({ entry, facts: clean, only: 3, protect: none }, true), { name: "feat/x", on: false, locked: true }, "locked never turns on");
  assert.equal(branchState({ entry, facts: clean, only: null, protect: none }).locked, true, "not known: locked");
  assert.equal(branchState({ entry: { path: WT2, branch: null, detached: true }, facts: clean, only: 0, protect: none }), null);
  assert.equal(branchState({ entry, facts: [...clean, { kind: "busy", name: "x" }], only: 0, protect: none }), null);
  assert.equal(branchState({ entry, facts: clean, only: 0, protect: new Set(["feat/x"]) }), null);
});

test("protectedBranches: the base, the main worktree's and every other worktree's branch", () => {
  const p = protectedBranches(parsePorcelain(PORCELAIN), WT, B);
  assert.ok(p.has("develop") && p.has("l") && p.has("g"));
  assert.ok(!p.has("feat/x"), "its own branch is not protected by itself");
});

test("inspect: the worktree's top, its main repo, base, facts and age, asked of git in order, each call an argument array with -C on its folder (never a shell line)", async () => {
  const { git, calls } = fakeGit();
  const i = await inspect(`${WT}/src`, git, (p) => (p === WT ? null : "x"));
  assert.equal(i.ok, true);
  assert.equal(i.path, WT, "a subfolder: the worktree's top");
  assert.equal(i.repo, REPO);
  assert.deepEqual(i.base, B);
  assert.deepEqual(i.facts.map((f) => f.kind), ["clean", "pushed", "merged"]);
  assert.equal(i.only, 0);
  assert.equal(i.age, 1700000000);
  assert.ok(calls.every((a) => a[0] === "-C" && typeof a[1] === "string"), "every call names its folder");
  assert.ok(calls.some((a) => a.includes("--no-optional-locks")), "status takes no locks");
  assert.ok(!calls.some((a) => a.includes("remove") || a.includes("-D")), "inspect removes nothing");
});

test("inspect: refuses what it cannot place (not a repo, no main repo, not listed, the main worktree)", async () => {
  assert.equal((await inspect("/x", fakeGit({ "rev-parse --show-toplevel": () => R(128) }).git)).reason, "notRepo");
  assert.equal((await inspect(WT, fakeGit({ "rev-parse": () => R(0, "/w/bare.git") }).git)).reason, "noMain");
  assert.equal((await inspect("/wt/other", fakeGit({ "rev-parse --show-toplevel": () => R(0, "/wt/other") }).git)).reason, "notListed");
  assert.equal((await inspect(REPO, fakeGit().git)).reason, "isMain");
  const thrown = fakeGit({ "rev-parse --show-toplevel": () => { throw new Error("no git"); } });
  assert.equal((await inspect(WT, thrown.git)).reason, "notRepo", "a call that throws is a failure");
});

test("inspect: the base falls back to the main worktree's branch when origin has no HEAD", async () => {
  const { git, calls } = fakeGit({ "symbolic-ref refs/remotes/origin/HEAD": () => R(1) });
  const i = await inspect(WT, git);
  assert.deepEqual(i.base, { name: "develop", ref: "develop" });
  assert.ok(calls.some((a) => a.includes("--is-ancestor") && a.at(-1) === "develop"));
});

test("inspect: a repo with no remote has no push fact (nothing can be pushed); merged into the base is clean, not merged is a loss; a failing git remote is asked as usual", async () => {
  const local = { remote: () => R(0, ""), "symbolic-ref refs/remotes/origin/HEAD": () => R(1) };
  const { git, calls } = fakeGit({ ...local, "rev-list HEAD": (_d, a) => R(0, a.at(-1) === "--remotes" ? "248\n" : "0\n") });
  const i = await inspect(WT, git);
  assert.deepEqual(i.facts.map((f) => f.kind), ["clean", "merged"]);
  assert.ok(!calls.some((a) => a.includes("rev-list") && a.at(-1) === "--remotes"), "without a remote, rev-list --not --remotes would count every commit: it is not asked");
  assert.deepEqual(removePlan(i, { roots: ["/wt"], branch: branchState(i) }).steps.map((s) => s.slice(2, 4).join(" ")), ["worktree remove", "branch -D"]);
  const ahead = await inspect(WT, fakeGit({ ...local, "rev-list HEAD": () => R(0, "3\n"), "merge-base --is-ancestor": () => R(1) }).git);
  assert.deepEqual(ahead.facts.map((f) => f.kind), ["clean", "unmerged"]);
  assert.equal(removePlan(ahead, { roots: ["/wt"] }).reason, "changed");
  assert.equal(branchState(ahead).locked, true, "work that is nowhere else: the branch stays");
  const failed = await inspect(WT, fakeGit({ remote: () => R(128), "rev-list HEAD": () => R(0, "2\n") }).git);
  assert.deepEqual(failed.facts.map((f) => f.kind), ["clean", "unpushed", "merged"], "git remote failing: the push check");
  const origin = await inspect(WT, fakeGit({ remote: () => R(0, "origin\n") }).git);
  assert.deepEqual(origin.facts.map((f) => f.kind), ["clean", "pushed", "merged"], "a remote: the push check");
});

test("removePlan: worktree remove in the main repo, then branch -D when the toggle is on", async () => {
  const i = await inspect(WT, fakeGit().git);
  const plan = removePlan(i, { roots: ["/wt"], branch: branchState(i) });
  assert.deepEqual(plan, { ok: true, steps: [["-C", REPO, "worktree", "remove", WT], ["-C", REPO, "branch", "-D", "feat/x"]] });
  assert.deepEqual(removePlan(i, { roots: ["/wt"], branch: branchState(i, false) }).steps, [gitArgs.remove(REPO, WT, false)], "toggle off: the branch stays");
});

test("removePlan: the safety checks refuse, and say why", async () => {
  const i = await inspect(WT, fakeGit().git);
  assert.equal(removePlan(i, { roots: ["/elsewhere"] }).reason, "notUnderRoots", "a session's folder must be under the roots");
  assert.equal(removePlan(i, { roots: null }).ok, true, "from the list: no roots asked");
  assert.equal(removePlan({ ...i, list: i.list.filter((e) => e.path !== WT) }).reason, "notListed");
  assert.equal(removePlan({ ...i, path: REPO, entry: i.list[0] }).reason, "isMain");
  assert.equal(removePlan({ ...i, entry: { ...i.entry, locked: true } }).reason, "lockedWt");
  assert.equal(removePlan({ ok: false, reason: "noMain" }).reason, "noMain");
  const busy = { ...i, facts: [...i.facts, { kind: "busy", name: "x" }] };
  assert.equal(removePlan(busy, { force: true }).reason, "busy", "a busy folder never goes, not even forced");
});

test("removePlan: losses need force; force adds --force; a locked or protected branch is never deleted", async () => {
  const dirty = await inspect(WT, fakeGit({ status: () => R(0, " M a\n") }).git);
  assert.equal(removePlan(dirty, { branch: branchState(dirty, true) }).reason, "changed");
  assert.deepEqual(removePlan(dirty, { force: true, branch: branchState(dirty, true) }).steps,
    [["-C", REPO, "worktree", "remove", "--force", WT], ["-C", REPO, "branch", "-D", "feat/x"]], "forced, with the toggle turned on");
  const only = await inspect(WT, fakeGit({ "rev-list HEAD": () => R(0, "2\n"), "merge-base --is-ancestor": () => R(1) }).git);
  assert.equal(branchState(only).locked, true);
  assert.deepEqual(removePlan(only, { force: true, branch: { name: "feat/x", on: true, locked: false } }).steps.length, 1,
    "work nowhere else: no branch -D whatever the toggle says");
  const i = await inspect(WT, fakeGit().git);
  assert.equal(removePlan({ ...i, protect: new Set(["feat/x"]) }, { branch: { name: "feat/x", on: true, locked: false } }).steps.length, 1, "protected");
  assert.equal(removePlan(i, { branch: { name: "other", on: true, locked: false } }).steps.length, 1, "only its own branch");
});

test("metaOf, busyIn, repoFolders, groupRows: the list's phrases and groups", async () => {
  assert.deepEqual(metaOf([{ kind: "clean" }, { kind: "pushed" }, { kind: "merged", into: "develop" }]), [{ key: "wt.meta.merged", params: { into: "develop" } }]);
  assert.deepEqual(metaOf([{ kind: "clean" }, { kind: "unpushed", n: 4 }, { kind: "unmerged", into: "d" }]).map((m) => m.key), ["wt.meta.unmerged", "wt.meta.unpushed"]);
  assert.deepEqual(metaOf([{ kind: "unknown", check: "status" }]).map((m) => m.key), ["wt.meta.unknown"]);
  const sessions = [{ id: "a", name: "A", dir: `${WT}/src`, state: "working" }, { id: "b", name: "B", dir: `${WT}-2` }];
  assert.equal(busyIn(WT, sessions)?.name, "A");
  assert.equal(busyIn(WT, sessions, "a"), null, "itself is not busy");
  assert.equal(busyIn(`${WT}-2`, sessions)?.name, "B");
  assert.equal(busyIn("/wt/repo", sessions.slice(1))?.name, "B", "a session under the folder");
  assert.deepEqual(repoFolders({ folder: "/a/", repos: ["/b", "/a"] }), ["/a", "/b"]);
  const ok = await inspect(WT, fakeGit().git);
  const dirty = await inspect(WT, fakeGit({ status: () => R(0, "?? x") }).git);
  const g = groupRows([{ id: "1", info: ok }, { id: "2", info: dirty }, { id: "3", info: { ok: false, reason: "notRepo" }, name: "gone" },
    { id: "4", info: null, name: "busy", busy: { name: "A", state: "working" } }]);
  assert.deepEqual(g.map((x) => [x.id, x.rows.map((r) => r.id)]), [["clean", ["1"]], ["risky", ["2", "3"]], ["busy", ["4"]]]);
  assert.equal(g[2].rows[0].state, "working");
  assert.equal(g[0].rows[0].name, "feat/x");
});

test("agentIn: a live agent terminal in the folder or under it, from Herdr's terminals (side branches and sub-agents too)", () => {
  const term = (address, cwd, o = {}) => ({ address, program: {key:"claude",agent:true}, foreground: { argv: ["/usr/local/bin/claude"], cwd }, ...o });
  assert.equal(agentIn(WT, [term("a", `${WT}/src`)])?.address, "a");
  assert.equal(agentIn(WT, [term("a", `${WT}/src`)], undefined, "a"), null, "the session being finished is not counted");
  assert.equal(agentIn(WT, [term("b", `${WT}-2`)]), null, "a sibling folder is not under it");
  assert.equal(agentIn(WT, [{ address: "c", foreground: { argv: ["zsh"], cwd: WT } }]), null, "a shell is not an agent");
  assert.equal(agentIn(WT, [term("d", WT, { parent: "x", labels: { side: "1" } })])?.address, "d", "a child terminal counts");
  assert.equal(agentIn(WT, [term("e", WT, { state: "dead" })]), null, "an ended one is not");
});

test("store: archive marks the record; a session live again after the grace is listed again", () => {
  const s0 = { version: 1, records: { a: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, name: "n" } } };
  const s1 = archive(s0, "a", 1000);
  assert.equal(s1.records.a.archived, true);
  assert.equal(s1.records.a.name, "n", "the rest of the record stays");
  assert.equal(archive(s0, "new", 5).records.new.archived, true, "a session with no record yet");
  assert.equal(reviveArchived(s1, ["a"], 2000), s1, "inside the grace: its tab may still be closing");
  assert.equal(reviveArchived(s1, ["a"], 1000 + 30001).records.a.archived, false);
  assert.equal(reviveArchived(s1, ["b"], 99999), s1, "not live: stays archived");
});

const { finishView, worktreesView } = await import("../ui/worktrees.js");
const tk = tokens(true);
const LANG = "ru";
const tr = (k, p) => t(LANG, k, p);
const noop = () => null;
const H2 = { close: noop, finish: noop, only: noop, force: noop, branch: noop, remove: noop, removeClean: noop };
const W = { name: "feat/x", path: "~/wt/feat-x" };
const draw = (m) => { reset(); finishView({ session: "S", worktree: W, facts: [], branch: null, ...m }, tk, LANG, H2); };
const ids = () => state.ids.filter((x) => /^pb-wt-(finish|only|force|cancel|close|branch)$/.test(x)).sort();

test("finishView: checking shows the path, a quiet line and only Cancel", () => {
  draw({ checking: true });
  assert.ok(state.texts.includes(tr("wt.checking")) && state.texts.includes(W.path));
  assert.deepEqual(ids(), ["pb-wt-cancel"]);
});

test("finishView: nothing to lose, something to lose, busy, plain", () => {
  draw({ facts: [{ kind: "clean" }, { kind: "pushed" }, { kind: "merged", into: "develop" }], branch: { name: "feat/x", on: true, locked: false } });
  assert.deepEqual(ids(), ["pb-wt-branch", "pb-wt-cancel", "pb-wt-finish"]);
  assert.ok(state.texts.includes(tr("wt.finish")));
  draw({ facts: [{ kind: "dirty", n: 1 }, { kind: "unknown", check: "push" }, { kind: "merged", into: "d" }], branch: { name: "feat/x", on: false, locked: false } });
  assert.deepEqual(ids(), ["pb-wt-branch", "pb-wt-cancel", "pb-wt-force", "pb-wt-only"]);
  assert.ok(state.texts.includes(tr("wt.fact.unknown.push")), "an unknown check is said as one");
  draw({ facts: [{ kind: "clean" }, { kind: "busy", name: "B" }], branch: null });
  assert.deepEqual(ids(), ["pb-wt-cancel", "pb-wt-only"]);
  draw({ worktree: null });
  assert.deepEqual(ids(), ["pb-wt-cancel", "pb-wt-finish"]);
  assert.ok(state.texts.includes(tr("wt.finish.plain")));
});

test("finishView: a git error in the error block (mono wait on raise) and only Close, or Close and Only close", () => {
  draw({ facts: [{ kind: "clean" }], error: "fatal: nope", failed: true });
  assert.ok(state.texts.includes("fatal: nope"));
  const at = state.calls.findIndex((c) => c[0] === "child" && c[1] === "fatal: nope");
  const before = state.calls.slice(Math.max(0, at - 8), at);
  assert.ok(before.some((c) => c[0] === "bg" && c[1] === tk.color.raise) && before.some((c) => c[0] === "text_color" && c[1] === tk.color.wait));
  assert.deepEqual(ids(), ["pb-wt-close"]);
  draw({ facts: [], error: "x", failed: true, canOnly: true });
  assert.deepEqual(ids(), ["pb-wt-close", "pb-wt-only"]);
});

test("finishView: a worktree without a session: no session to close, so Cancel and a plain Remove anyway (no primary) are all there is", () => {
  draw({ session: null, facts: [{ kind: "dirty", n: 2 }], branch: { name: "feat/x", on: false, locked: false } });
  assert.deepEqual(ids(), ["pb-wt-branch", "pb-wt-cancel", "pb-wt-force"]);
  assert.ok(!state.texts.includes(tr("wt.only")) && !state.texts.includes(tr("wt.hint")));
  draw({ session: null, facts: [{ kind: "clean" }], branch: null });
  assert.ok(state.texts.includes(tr("wt.remove")), "nothing to lose any more: Remove");
});

test("worktreesView: loading and error states; Remove the clean ones off while loading; the action column is as wide on a busy row, which leaves it empty, so the ages stand on one line", () => {
  reset();
  worktreesView({ project: "p", groups: [], loading: true }, tk, LANG, H2);
  assert.ok(state.texts.includes(tr("wt.checking")));
  reset();
  worktreesView({ project: "p", groups: [{ id: "clean", rows: [{ id: "a", name: "x", meta: "m", age: "1 д" }] }], error: "fatal: y" }, tk, LANG, H2);
  assert.ok(state.texts.includes("fatal: y") && state.ids.includes("pb-wts-rm-a"));
  reset();
  worktreesView({ project: "p", groups: [{ id: "busy", rows: [{ id: "b", name: "y", meta: "Claude", age: "2 d", state: "working", program: "claude" }] }] }, tk, LANG, H2);
  assert.ok(state.calls.some((c) => c[0] === "w" && c[1] === 76) && !state.ids.includes("pb-wts-rm-b"));
});

const { default: Patchbay } = await import("../main.js");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  notify() {}, sleep: () => new Promise((r) => setImmediate(r)), stop_propagation() {} });
async function settle() { for (let i = 0; i < 80; i++) { await new Promise((r) => setImmediate(r)); if (!spawned.length) continue; const now = spawned; spawned = []; await Promise.all(now); } }
const gitCalls = () => H.execs.filter(([c]) => c === "git").map(([, a]) => a);
const removals = () => gitCalls().filter((a) => a.includes("remove") || a.includes("-D"));
beforeEach(() => { spawned = []; });

function finishCopy(props, exec = hostGit()) {
  resetHost({ exec, home: "/h", props: { role: "finish", lang: "ru", dark: true, overlay: "ovF", ...props } });
  const v = new Patchbay();
  v.init({}, mkcx());
  return v;
}
const SESSION = { id: "s1", name: "S", tab: "t1", address: "a1", sharedTab: false };

test("main finish: a session in the project's own folder: Finish closes its tab and hands it over to be archived", async () => {
  const v = finishCopy({ session: SESSION, dir: null });
  await settle();
  reset(); v.render();
  assert.ok(state.texts.includes(tr("wt.title.plain")));
  v.fwOnly();
  assert.deepEqual(H.runs, [["tab.close", { id: "t1", confirmed: true }]]);
  assert.equal(H.shared["patchbay.finish.done"].id, "s1");
  assert.deepEqual(H.closed, ["ovF"]);
  assert.deepEqual(gitCalls(), [], "no git at all");
});

test("main finish: clean worktree: the checks, then close, wait for the agent, check again, remove with the branch", async () => {
  const v = finishCopy({ session: SESSION, dir: WT, roots: ["/wt"], sessions: [] });
  H.terminals = [{ address: "a1" }];
  reset(); v.render();
  assert.ok(state.texts.includes(tr("wt.checking")), "checking while git runs");
  await settle();
  reset(); v.render();
  assert.ok(state.ids.includes("pb-wt-finish") && state.ids.includes("pb-wt-branch"));
  v.fwFinish(false, mkcx());
  assert.deepEqual(H.runs, [["tab.close", { id: "t1", confirmed: true }]]);
  H.terminals = [];
  await settle();
  assert.deepEqual(removals(), [["-C", REPO, "worktree", "remove", WT], ["-C", REPO, "branch", "-D", "feat/x"]], "the agent ended: removed with the branch");
  assert.deepEqual(H.closed, ["ovF"]);
  assert.equal(H.shared["patchbay.finish.done"].id, "s1");
});

test("main finish: the agent does not stop: nothing is removed, the window says so", async () => {
  const v = finishCopy({ session: SESSION, dir: WT, roots: ["/wt"] });
  H.terminals = [{ address: "a1" }];
  await settle();
  v.fwFinish(false, mkcx());
  await settle();
  assert.deepEqual(removals(), []);
  assert.equal(v.fw.error, tr("wt.error.alive"));
  assert.deepEqual(H.closed, []);
});

test("main finish: a tab shared with another agent: only this terminal ends, and only once", async () => {
  const v = finishCopy({ session: { ...SESSION, sharedTab: true }, dir: null });
  await settle();
  v.fwOnly(); v.fwOnly();
  assert.deepEqual(H.runs, [["terminal.kill", { terminal: "a1" }]]);
});

test("main finish: Finish checks the worktree again, so losses since the window opened stop a plain Finish as changed, not failed (the owner looks and chooses again); Remove anyway forces", async () => {
  let dirty = false;
  const v = finishCopy({ session: SESSION, dir: WT, roots: ["/wt"] }, hostGit({ status: () => R(0, dirty ? " M a\n" : "") }));
  await settle();
  dirty = true;
  v.fwFinish(false, mkcx());
  await settle();
  assert.deepEqual(removals(), []);
  assert.equal(v.fw.error, tr("wt.error.changed"));
  assert.equal(v.fw.failed, false, "the owner can still choose");
  v.fwFinish(true, mkcx());
  await settle();
  assert.deepEqual(removals(), [["-C", REPO, "worktree", "remove", "--force", WT]], "forced; the branch toggle was off (losses)");
});

test("main finish: git fails: its stderr stays in the window with Close; the session stays closed", async () => {
  const v = finishCopy({ session: SESSION, dir: WT, roots: ["/wt"] },
    hostGit({ "worktree remove": () => ({ code: 128, stdout: "", stderr: "fatal: cannot remove\n" }) }));
  await settle();
  v.fwFinish(false, mkcx());
  await settle();
  assert.equal(v.fw.error, `${tr("wt.error.git")}\nfatal: cannot remove`);
  assert.equal(v.fw.failed, true);
  assert.deepEqual(H.closed, []);
  reset(); v.render();
  assert.ok(state.ids.includes("pb-wt-close") && !state.ids.includes("pb-wt-only"));
});

test("main finish: a session folder outside the project's worktree roots is refused", async () => {
  const v = finishCopy({ session: SESSION, dir: WT, roots: ["/elsewhere"] });
  await settle();
  v.fwFinish(false, mkcx());
  await settle();
  assert.deepEqual(removals(), []);
  assert.equal(v.fw.error, tr("wt.error.notUnderRoots"));
});

test("main finish: opened from the list (no session): closing asks for the list again", async () => {
  const v = finishCopy({ session: null, dir: WT, from: "p1", sessions: [] });
  await settle();
  v.fwFinish(false, mkcx());
  await settle();
  assert.equal(removals().length, 2);
  assert.deepEqual(H.runs, [], "no tab to close");
  v.close();
  assert.equal(H.shared["patchbay.worktrees.request"].projectId, "p1");
});

function listCopy(exec = hostGit(), sessions = []) {
  resetHost({ exec, home: "/h", props: { role: "worktrees", lang: "ru", dark: true, overlay: "ovL",
    project: { id: "p1", name: "proj", folder: REPO, repos: [REPO] }, sessions } });
  const v = new Patchbay();
  v.init({}, mkcx());
  return v;
}

test("main list: every worktree but each repo's own folder (git lists it first), grouped; a busy one shows its agent, a locked one is risky", async () => {
  const v = listCopy(hostGit(), [{ id: "x", name: "Agent X", dir: WT2, state: "working" }]);
  await settle();
  const g = v.wlGroups();
  assert.deepEqual(g.map((x) => [x.id, x.rows.map((r) => r.path)]), [
    ["clean", [WT, "/wt/repo/gone"]], ["risky", ["/wt/repo/locked"]], ["busy", [WT2]]]);
  assert.equal(g[0].rows[0].meta, tr("wt.meta.merged", { into: "develop" }));
  assert.equal(g[1].rows[0].meta, tr("wt.meta.locked"));
  assert.equal(g[2].rows[0].meta, "Agent X");
  assert.equal(gitCalls().filter((a) => a.includes("list")).length, 1 + 3, "the repo listed once (folder and repos are one), each worktree but the busy one checked");
  reset(); v.render();
  assert.ok(state.ids.includes("pb-wts-clean") && state.texts.includes(tr("wt.removeClean", { n: 2 })));
});

test("main list: Remove on a clean row removes it with its branch and loads again; a locked one is refused", async () => {
  const v = listCopy();
  await settle();
  v.wlRemove(v.wl.items.find((x) => x.path === WT).id, mkcx());
  await settle();
  assert.deepEqual(removals(), [["-C", REPO, "worktree", "remove", WT], ["-C", REPO, "branch", "-D", "feat/x"]]);
  assert.equal(v.wl.loading, false);
  H.execs.length = 0;
  assert.equal(await v.wlRemoveOne(v.wl.items.find((x) => x.path === "/wt/repo/locked")), false);
  assert.deepEqual(removals(), []);
  assert.equal(v.wl.error, tr("wt.error.lockedWt"));
});

test("main list: Remove… on a risky row opens the Finish window for it, without a session, and closes the list", async () => {
  const v = listCopy(hostGit({ status: (dir) => R(0, dir === WT ? " M a\n" : "") }));
  await settle();
  v.wlRemove(v.wl.items.find((x) => x.path === WT).id, mkcx());
  const spec = H.opened.at(-1);
  assert.equal(spec.props.role, "finish");
  assert.equal(spec.props.session, null);
  assert.equal(spec.props.dir, WT);
  assert.equal(spec.props.from, "p1");
  assert.deepEqual(H.closed, ["ovL"]);
  assert.deepEqual(removals(), []);
});

test("main list: Remove the clean ones goes one by one and stops at the first that stays, git's error shown", async () => {
  const v = listCopy(hostGit({ "worktree remove": (_d, a) => (a.at(-1) === WT ? { code: 128, stdout: "", stderr: "fatal: busy\n" } : R(0)) }));
  await settle();
  reset(); v.render();
  state.clicks["pb-wts-clean"]({}, mkcx());
  await settle();
  assert.deepEqual(removals().map((a) => a.slice(2)), [["worktree", "remove", WT]], "the first failed: the second was not tried");
  assert.equal(v.wl.error, `${tr("wt.error.git")}\nfatal: busy`);
  reset(); v.render();
  assert.ok(state.texts.includes(v.wl.error));
});

test("main: an agent working in the worktree right now (not in the window's sessions) stops a removal", async () => {
  const agent = { address: "z", program: { key: "claude", agent: true }, foreground: { argv: ["claude"], cwd: `${WT}/src` } };
  const v = listCopy();
  await settle();
  H.terminals = [agent];
  v.wlRemove(v.wl.items.find((x) => x.path === WT).id, mkcx());
  await settle();
  assert.deepEqual(removals(), []);
  assert.equal(v.wl.error, tr("wt.error.busy"));
  const f = finishCopy({ session: SESSION, dir: WT, roots: ["/wt"], sessions: [] });
  await settle();
  H.terminals = [agent];
  f.fwFinish(true, mkcx());
  await settle();
  assert.deepEqual(removals(), [], "not even forced");
  assert.equal(f.fw.error, tr("wt.error.busy"));
});

test("main sidebar: Finish… and Worktree… open their windows; a finished session is archived", async () => {
  const { parseConfig } = await import("../lib/config.js");
  resetHost({ home: "/h" });
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, { role: "sidebar", loaded: true, config: parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W",
    projects: [{ id: "p1", name: "proj", folder: REPO, worktreeRoots: ["/wt"] }] }] }), "/h"),
  store: { version: 1, records: {} }, live: [{ id: "s1", address: "a1", tab: "t1" }], published: {}, dirty: false, saving: false });
  v.sessions = () => [{ id: "s1", name: "S", projectId: "p1", dir: `${WT}/src`, cwd: WT, state: "working", tab: "t1" }];
  v.flush = async () => {};
  v.publish = () => {};
  v.menuAct({ name: "finish", id: "s1" }, mkcx());
  const f = H.opened.at(-1);
  assert.equal(f.props.role, "finish");
  assert.equal(f.props.dir, `${WT}/src`);
  assert.deepEqual(f.props.session, { id: "s1", name: "S", tab: "t1", address: "a1", sharedTab: false });
  v.menuAct({ name: "worktrees", id: "p1" }, mkcx());
  assert.equal(H.opened.at(-1).props.role, "worktrees");
  assert.deepEqual(H.opened.at(-1).props.project, { id: "p1", name: "proj", folder: REPO, repos: [] });
  v.sessions = () => [{ id: "s1", name: "S", projectId: "p1", dir: REPO, cwd: REPO, state: "working" }];
  v.menuAct({ name: "finish", id: "s1" }, mkcx());
  assert.equal(H.opened.at(-1).props.dir, null, "the project's own folder: nothing to check");
  v.finished("s1", mkcx());
  assert.equal(v.store.records.s1.archived, true);
});

test("agentIn protects a worktree occupied by OpenCode", () => {
 const term = {address:"oc",state:"live",program:{key:"opencode"},cwd:"/repo/wt"};
 assert.equal(agentIn("/repo/wt", [term], new Set(["opencode"])), term);
});

const asked = (calls) => calls.map((a) => `${a[1]} ${a.slice(2).join(" ")}`);
test("inspect: the exact git calls in order, and where each refusal stops; an empty top is no repo, asked before trim, which reads an empty path as /", async () => {
  const full = fakeGit();
  await inspect(WT, full.git);
  assert.deepEqual(asked(full.calls), [
    `${WT} rev-parse --show-toplevel`, `${WT} rev-parse --path-format=absolute --git-common-dir`, `${REPO} worktree list --porcelain`,
    `${REPO} symbolic-ref --quiet --short refs/remotes/origin/HEAD`, `${REPO} remote`, `${WT} --no-optional-locks status --porcelain`,
    `${WT} rev-list --count HEAD --not --remotes`, `${WT} merge-base --is-ancestor HEAD origin/develop`,
    `${WT} rev-list --count HEAD --not --remotes origin/develop`, `${WT} log -1 --format=%ct`]);
  const local = fakeGit({ remote: () => R(0, "") });
  await inspect(WT, local.git);
  assert.equal(asked(local.calls).filter((c) => c.endsWith("--not --remotes")).length, 0, "no remote: no unpushed count");
  const noBase = fakeGit({ "symbolic-ref refs/remotes/origin/HEAD": () => R(1), "worktree list": () => R(0, PORCELAIN.replace("branch refs/heads/develop", "detached")) });
  const nb = await inspect(WT, noBase.git);
  assert.deepEqual(asked(noBase.calls).slice(5), [`${WT} --no-optional-locks status --porcelain`, `${WT} rev-list --count HEAD --not --remotes`, `${WT} log -1 --format=%ct`]);
  assert.deepEqual([nb.base, nb.only, nb.facts.at(-1)], [null, null, { kind: "unknown", check: "merge" }]);
  const stops = async (over, dir = WT) => { const g = fakeGit(over); const r = await inspect(dir, g.git); return [r.reason, g.calls.length]; };
  assert.deepEqual(await stops({ "rev-parse --show-toplevel": () => R(1) }), ["notRepo", 1]);
  assert.deepEqual(await stops({ "rev-parse --show-toplevel": () => R(0, "  \n") }), ["notRepo", 1], "an empty top is no repo");
  assert.deepEqual(await stops({ "rev-parse": () => R(128) }), ["noMain", 2]);
  assert.deepEqual(await stops({ "worktree list": () => R(128) }), ["noMain", 3]);
  assert.deepEqual(await stops({ "worktree list": () => R(0, PORCELAIN.replace(`worktree ${REPO}`, "worktree /w/elsewhere")) }), ["noMain", 3]);
  assert.deepEqual(await stops({}, "/wt/repo/locked/x"), ["isMain", 3], "a dir outside WT resolves to the repo");
  assert.deepEqual(await stops({ "rev-parse --show-toplevel": () => R(0, "/wt/other\n") }), ["notListed", 3]);
  const noAge = await inspect(WT, fakeGit({ "log -1": () => R(0, "x\n") }).git);
  assert.equal(noAge.age, null);
  const busy = await inspect(WT, fakeGit().git, () => undefined);
  assert.equal(busy.facts.some((f) => f.kind === "busy"), false, "busyOf undefined: not busy");
});

test("factsOf: no remote means no push fact; a merge-base code other than 0 or 1 is not known", () => {
  assert.deepEqual(factsOf({ remotes: false, status: R(0), unpushed: null, merged: R(0) }, B), [{ kind: "clean" }, { kind: "merged", into: "develop" }]);
  assert.deepEqual(factsOf({ status: R(0), unpushed: R(0, "-1"), merged: R(2) }, B, null).map((f) => f.check ?? f.kind), ["clean", "push", "merge"]);
  assert.deepEqual(factsOf(null, null).map((f) => f.check), ["status", "push", "merge"]);
  for (const code of [0, 1]) assert.deepEqual(factsOf({ status: R(0), unpushed: R(0, "0"), merged: R(code) }, null)[2], { kind: "unknown", check: "merge" }, "no base");
});

test("removePlan: the first refusal wins, in the order of the checks (not listed, the main worktree, locked by git, outside the session's worktreeRoots, busy, losses unless forced); branch -D only with every condition", async () => {
  const i = await inspect(WT, fakeGit().git);
  const bad = { ...i, list: i.list.filter((e) => e.path !== WT), entry: { ...i.entry, locked: true }, facts: [{ kind: "busy", name: "x" }, { kind: "dirty", n: 1 }] };
  const opts = { roots: ["/elsewhere"] };
  assert.equal(removePlan(bad, opts).reason, "notListed");
  assert.equal(removePlan({ ...bad, list: [{ path: WT }, ...i.list] }, opts).reason, "isMain");
  assert.equal(removePlan({ ...bad, list: i.list, repo: WT }, opts).reason, "isMain", "the repo's own folder");
  assert.equal(removePlan({ ...bad, list: i.list }, opts).reason, "lockedWt");
  assert.equal(removePlan({ ...bad, list: i.list, entry: i.entry }, opts).reason, "notUnderRoots");
  assert.equal(removePlan({ ...bad, list: i.list, entry: i.entry }).reason, "busy");
  assert.equal(removePlan({ ...bad, list: i.list, entry: i.entry, facts: bad.facts.slice(1) }).reason, "changed");
  assert.equal(removePlan({ ...i, entry: { ...i.entry, path: "/x" } }).reason, "notListed", "the entry is another folder's");
  assert.equal(removePlan({ ...i, path: REPO, entry: { ...i.entry, path: "/x" } }).reason, "notListed", "not listed before the main worktree");
  assert.equal(removePlan({ ok: false }).reason, "notListed");
  assert.equal(removePlan(undefined).reason, "notListed");
  const on = { name: "feat/x", on: true, locked: false };
  const drops = (info, branch = on) => removePlan(info, { branch }).steps.length === 2;
  assert.equal(drops(i), true);
  assert.equal(drops({ ...i, entry: { ...i.entry, detached: true } }), false, "detached");
  assert.equal(drops({ ...i, only: null }), false, "only not known");
  assert.equal(drops({ ...i, only: 1 }), false, "only > 0");
  assert.equal(drops({ ...i, protect: undefined }), true, "no protect set");
  assert.equal(drops(i, { ...on, locked: true }), false, "locked toggle");
  assert.equal(drops(i, { ...on, on: false }), false, "toggle off");
  assert.equal(drops(i, null), false, "no toggle");
  assert.equal(drops({ ...i, entry: { ...i.entry, branch: null } }, { ...on, name: null }), false, "no branch");
});

test("groupRows: each row's exact shape", async () => {
  const ok = await inspect(WT, fakeGit().git);
  const locked = { ...ok, entry: { ...ok.entry, locked: true } };
  const g = groupRows([{ id: "1", info: ok, name: "N", path: "/p" }, { id: "2", info: locked },
    { id: "3", info: null, busy: { name: "A", program: "opencode" } }, { id: "4", info: { ok: false }, name: "gone" }]);
  assert.deepEqual(g, [
    { id: "clean", rows: [{ id: "1", name: "N", age: 1700000000, path: "/p", meta: [{ key: "wt.meta.merged", params: { into: "develop" } }] }] },
    { id: "risky", rows: [{ id: "2", name: "feat/x", age: 1700000000, path: WT, meta: [{ key: "wt.meta.locked", params: {} }] },
      { id: "4", name: "gone", age: null, path: null, meta: [{ key: "wt.meta.unknown", params: {} }] }] },
    { id: "busy", rows: [{ id: "3", name: "", age: null, path: null, meta: null, busyName: "A", program: "opencode", state: null }] }]);
  assert.deepEqual(groupRows(null).map((x) => x.rows.length), [0, 0, 0]);
});

test("endedInCore: only the core's own word ends a terminal (a state that is not live, or no such terminal); silence, junk and an error say nothing", () => {
  const said = (code, body) => endedInCore({ code, stdout: typeof body === "string" ? body : JSON.stringify(body) });
  assert.deepEqual(coreStateArgs("t7"), ["get", "t7", "--json"]);
  assert.equal(said(0, { state: "finished" }), true);
  assert.equal(said(3, { error: { kind: "not_found" } }), true);
  for (const [code, body] of [[0, { state: "live" }], [0, {}], [0, ""], [0, "not json"], [1, { error: { kind: "unreachable" } }], [1, { state: "finished" }]]) {
    assert.equal(said(code, body), false, JSON.stringify(body));
  }
  assert.equal(endedInCore(null), false);
});
