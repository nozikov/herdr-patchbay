import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
const { default: Patchbay } = await import("../main.js");
const { GIT_REQ, GIT_CLOSED, GIT_MEMORY, HISTORY_TYPING_MS, TASKS_SIZE } = await import("../roles/shared.js");

const ID = "a".repeat(40), OTHER = "b".repeat(40);
const record = (id = ID) => `${id}\x1f\x1fAda\x1fa@b\x1f100\x1fHEAD -> main\x1fSubject\x1e`;
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const CONFIG = { worlds: [{ projects: [{ id: "p", name: "Project", folder: "/project" }] }], language: "en", theme: "dark" };
let afters, jobs;
const cx = () => ({ notify() {}, stop_propagation() {}, bind_keys() {}, focus_handle: () => ({ release() {}, focus() {} }),
  spawn(f) { const p = f(cx()); jobs.push(p); return p; }, timer: { after(ms, f) { afters.push([ms, f]); } } });
async function settle() { for (let i = 0; i < 25; i++) await new Promise((r) => setImmediate(r)); }
const made = () => Object.assign(Object.create(Patchbay.prototype), { config: CONFIG, gitReqAt: 0 });
function fakeGit(_cmd, a) {
  if (a[2] === "rev-parse") return ok(a.includes("--show-toplevel") ? "/repo\n" : `${ID}\n`);
  if (a[2] === "symbolic-ref") return ok("main\n");
  if (a[2] === "for-each-ref") return ok("refs/heads/main\x1f\n");
  if (a[2] === "log") return ok(a.includes("--format=%an") ? "Ada\n" : record());
  if (a[2] === "show") return ok(["", "Ada", "100", "Subject\n\nBody"].join("\0"));
  if (a[2] === "diff" && a.includes("--name-status")) return ok("A\0one.txt\0A\0two.txt\0");
  if (a[2] === "diff") return ok("@@ -0,0 +1 @@\n+hello\n");
  if (a[2] === "ls-files") return ok("one.txt\0two.txt\0");
  return ok();
}
beforeEach(() => { afters = []; jobs = []; resetHost({ exec: fakeGit }); reset(); });
async function open() {
  H.props = { role: "git", overlay: "git-1", dir: "/repo", project: "Project", dark: true, lang: "en" };
  const v = new Patchbay(); v.init({}, cx()); await settle(); return v;
}

test("Git opens with history's overlay dimensions from the focused cwd, toggles, and falls back to project", () => {
  H.focused = { cwd: "/worktree" };
  const v = made(); v.openGit("p");
  assert.equal(H.opened[0].props.role, "git");
  assert.equal(H.opened[0].props.dir, "/worktree");
  assert.equal(H.opened[0].width, TASKS_SIZE.width);
  assert.equal(H.opened[0].height, TASKS_SIZE.height);
  v.openGit("p"); assert.equal(H.closed.length, 1);
  H.focused = null; v.openGit("p");
  assert.equal(H.opened.at(-1).props.dir, "/project");
});

test("request tick accepts fresh requests once and ignores old ones", () => {
  const v = made(); v.focusedProjectId = () => "p";
  H.shared[GIT_REQ] = { at: Date.now() };
  v.gitRequestTick(); v.gitRequestTick();
  assert.equal(H.opened.length, 1);
  const w = made(); H.shared[GIT_REQ] = { at: Date.now() - 10000 };
  w.gitRequestTick(); assert.equal(H.opened.length, 1);
});

test("loading picks a commit, loads details, and refuses cherry-pick for ancestors of HEAD", async () => {
  const v = await open(), g = v.gw;
  assert.equal(g.state, "ready"); assert.equal(g.picked, ID);
  assert.equal(g.detail.subject, "Subject"); assert.equal(g.canCherryPick, false);
  v.gitCherryPick(cx());
  assert.ok(!H.execs.some(([, a]) => a[2] === "cherry-pick"));
});

test("typing invalidates a running search before the debounce and searches only the newest text", async () => {
  const v = await open();
  const count = () => H.execs.filter(([, a]) => a[2] === "log" && !a.includes("--format=%an")).length;
  const initial = count();
  for (const text of ["first", "latest"]) { v.gw.findInput.set_value(text); v.gw.findInput.fire("change", cx()); }
  assert.equal(count(), initial);
  for (const [ms, f] of afters) if (ms === HISTORY_TYPING_MS) f(cx());
  await settle(); assert.equal(count(), initial + 1);
  assert.ok(H.execs.at(-1));
  assert.ok(H.execs.some(([, a]) => a.includes("--grep=latest")));
});

test("an old detail result cannot replace a newer selection", async () => {
  const v = await open(); let release;
  H.exec = (_cmd, a) => a[2] === "show" && a.at(-1) === OTHER
    ? new Promise((resolve) => { release = () => resolve(ok(["", "Old", "1", "Old"].join("\0"))); }) : fakeGit(_cmd, a);
  v.gitPick(OTHER, cx()); v.gitPick(ID, cx()); await settle();
  release(); await settle();
  assert.equal(v.gw.picked, ID); assert.equal(v.gw.detail.author, "Ada");
});

test("files open diff in place, next file changes it, Escape closes menu then diff then window", async () => {
  const v = await open(), h = v.gitHandlers();
  h.file("one.txt", cx()); await settle();
  assert.equal(v.gw.diff.file.path, "one.txt");
  assert.equal(v.gw.diff.left, "∅");
  h.fileStep(1, cx()); await settle(); assert.equal(v.gw.diff.file.path, "two.txt");
  h.filter("view", cx()); v.gitEscape(cx()); assert.equal(v.gw.menu, null); assert.ok(v.gw.diff);
  v.gitEscape(cx()); assert.equal(v.gw.diff, null); assert.equal(H.closed.length, 0);
  v.gitEscape(cx()); assert.deepEqual(H.closed, ["git-1"]);
});

test("the files list under «1/N files» opens and closes on its button, a picked file opens its diff and closes the list, Escape closes the list first", async () => {
  const v = await open(), h = v.gitHandlers();
  h.file("one.txt", cx()); await settle();
  h.filesMenu(cx()); assert.equal(v.gw.menu, "files");
  state.ids.length = 0; v.render(); assert.ok(state.ids.includes("pb-diff-files-list"));
  h.filesMenu(cx()); assert.equal(v.gw.menu, null);
  h.filesMenu(cx()); h.file("two.txt", cx()); await settle();
  assert.equal(v.gw.menu, null); assert.equal(v.gw.diff.file.path, "two.txt");
  h.filesMenu(cx()); v.gitEscape(cx()); assert.equal(v.gw.menu, null); assert.ok(v.gw.diff);
  h.filesMenu(cx()); h.closeDiff(cx()); assert.equal(v.gw.menu, null);
});

test("ref, date, path and sort selections reach git and view toggles avoid a reload", async () => {
  const v = await open(), h = v.gitHandlers();
  h.ref("main", cx()); await settle();
  h.menuPick("date", "week", cx()); await settle();
  h.pathsOpen("text", cx()); v.gw.pathsText.set_value("./one.txt\n"); h.pathsText(cx()); await settle();
  h.menuPick("sort", "topo", cx()); await settle();
  const a = H.execs.filter(([, args]) => args[2] === "log" && args.includes("--topo-order")).at(-1)[1];
  assert.ok(a.includes("main") && a.includes("--since=7.days.ago"));
  assert.deepEqual(a.slice(a.indexOf("--") + 1), ["one.txt"]);
  const n = H.execs.length; h.menuPick("view", "refs", cx());
  assert.equal(v.gw.show.refs, false); assert.equal(H.execs.length, n);
});

test("closing remembers filters and mode, releases resources and drops late diff results", async () => {
  const v = await open(); let release;
  H.exec = (_cmd, a) => a[2] === "diff" ? new Promise((resolve) => { release = () => resolve(ok("@@ -0,0 +1 @@\n+late")); }) : fakeGit(_cmd, a);
  v.gitFile("one.txt", cx()); v.gw.filters.user = "Ada"; v.gw.mode = "unified"; v.gw.split = 0.7;
  v.close(); release(); await settle();
  assert.deepEqual(H.shared[GIT_CLOSED], { id: "git-1" });
  assert.equal(H.shared[GIT_MEMORY].mode, "unified"); assert.equal(H.shared[GIT_MEMORY].filters.user, "Ada");
  assert.equal(v.gw.findInput.released, 1); assert.equal(v.gw.refInput.released, 1); assert.equal(v.gw.diff, null);
});

test("missing repo state is shown without requesting a log", async () => {
  H.exec = () => ({ code: 1, stdout: "", stderr: "not a repository" });
  const v = await open(); assert.equal(v.gw.state, "norepo");
  assert.equal(H.execs.length, 1);
});

test("the real view consumes the model and handlers and exposes the window actions", async () => {
  const v = await open(); v.render();
  assert.ok(state.ids.includes("pb-git"));
});

test("change navigation scrolls the diff handle and diff mode is retained", async () => {
  const v = await open(); v.gitFile("one.txt", cx()); await settle();
  const calls = [];
  v.gw.diff.scroll.scroll_to_item = (...args) => calls.push(args);
  v.gitHandlers().change(1, cx());
  assert.deepEqual(calls, [[0, "center"]]);
  v.gitHandlers().mode("unified", cx());
  assert.equal(v.gw.diff.mode, "unified"); assert.equal(v.gw.mode, "unified");
});

test("a failed git log displays git's error text", async () => {
  H.exec = (_cmd, args) => args[2] === "log" && !args.includes("--format=%an")
    ? { code: 1, stdout: "", stderr: "bad revision" } : fakeGit(_cmd, args);
  const v = await open();
  assert.equal(v.gw.state, "failed"); assert.equal(v.gw.error, "bad revision");
});

test("cherry-pick runs once while busy and refreshes refs and history after it completes", async () => {
  const v = await open(); let release;
  H.exec = (_cmd, args) => args[2] === "cherry-pick"
    ? new Promise((resolve) => { release = () => resolve(ok()); }) : fakeGit(_cmd, args);
  v.gw.canCherryPick = true;
  v.gitCherryPick(cx()); v.gitCherryPick(cx());
  assert.equal(H.execs.filter(([, args]) => args[2] === "cherry-pick").length, 1);
  release(); await settle();
  assert.equal(v.gw.state, "ready"); assert.equal(v.gw.busy, false);
  assert.equal(v.gw.note, "Commit applied");
});

test("paths: the menu offers typing and a tree; the tree applies its checked paths, ⌫ in the menu clears them", async () => {
  const v = await open(), h = v.gitHandlers();
  v.gw.pathOptions = ["docs/a.md", "docs/b.md", "src/x.js"];
  h.filter("paths", cx()); assert.equal(v.gw.menu, "paths");
  h.pathsOpen("tree", cx()); assert.equal(v.gw.menu, null); assert.ok(v.gw.pathTree);
  h.treeCheck("docs", true, cx()); h.treeFold("docs", cx());
  h.treeApply(cx()); await settle();
  assert.deepEqual(v.gw.paths, ["docs"]); assert.equal(v.gw.pathTree, null);
  const a = H.execs.filter(([, args]) => args[2] === "log").at(-1)[1];
  assert.deepEqual(a.slice(a.indexOf("--") + 1), ["docs"]);
  h.pathsClear(cx()); assert.deepEqual(v.gw.paths, ["docs"], "⌫ works only while the paths menu is open");
  h.filter("paths", cx()); h.pathsClear(cx()); await settle();
  assert.deepEqual(v.gw.paths, []); assert.equal(v.gw.menu, null);
});

test("Escape closes the paths tree before anything else", async () => {
  const v = await open(), h = v.gitHandlers();
  h.pathsOpen("tree", cx()); v.gitEscape(cx());
  assert.equal(v.gw.pathTree, null); assert.equal(H.closed.length, 0);
});
