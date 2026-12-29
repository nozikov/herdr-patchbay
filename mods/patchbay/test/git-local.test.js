import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, reset } from "./stubs/ui.mjs";
const { default: Patchbay } = await import("../main.js");
const { GIT_REQ, GIT_CLOSED } = await import("../roles/shared.js");
const { LOCAL } = await import("../lib/git-log.js");

const ID = "a".repeat(40);
const record = (id = ID) => `${id}\x1f\x1fAda\x1fa@b\x1f100\x1fHEAD -> main\x1fSubject\x1e`;
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const STATUS = " M one.txt\0";
const DIFF = "@@ -1,1 +1,1 @@\n-old\n+new\n";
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
  if (a.includes("--porcelain=v1")) return ok(STATUS);
  if (a[2] === "diff" && a.includes("--name-status")) return ok("A\0one.txt\0A\0two.txt\0");
  if (a[2] === "diff") return ok(DIFF);
  if (a[2] === "ls-files") return ok("one.txt\0two.txt\0");
  if (a[2] === "show") return ok(["", "Ada", "100", "Subject\n\nBody"].join("\0"));
  return ok();
}
beforeEach(() => { afters = []; jobs = []; resetHost({ exec: fakeGit }); reset(); });
async function openWindow(extra = {}) {
  H.props = { role: "git", overlay: "git-1", dir: "/repo", project: "Project", dark: true, lang: "en", ...extra };
  const v = new Patchbay(); v.init({}, cx()); await settle(); return v;
}

test("the local row sits first only with changes and no filters", async () => {
  const v = await openWindow(), g = v.gw;
  assert.equal(g.commits[0].id, LOCAL);
  assert.equal(g.commits[0].subject, "Local changes");
  assert.equal(g.picked, LOCAL);
  const statuses = () => H.execs.filter(([, a]) => a.includes("--porcelain=v1")).length;
  const before = statuses();
  g.findInput.set_value("x"); v.gitSearch(cx()); await settle();
  assert.ok(g.commits.every((c) => c.id !== LOCAL));
  assert.equal(statuses(), before);
  g.findInput.set_value(""); v.gitSearch(cx()); await settle();
  assert.equal(g.commits[0].id, LOCAL);
  H.exec = (_cmd, a) => a.includes("--porcelain=v1") ? ok("") : fakeGit(_cmd, a);
  v.gitSearch(cx()); await settle();
  assert.ok(g.commits.every((c) => c.id !== LOCAL));
});

test("picking local lists files and a file diff carries HEAD and working copy labels", async () => {
  const v = await openWindow(), g = v.gw;
  assert.equal(g.detail.subject, "Local changes");
  const files = g.detail.files.filter((f) => f.kind !== "folder");
  assert.deepEqual(files.map((f) => f.path), ["one.txt"]);
  assert.equal(g.canCherryPick, false);
  v.gitHandlers().file("one.txt", cx()); await settle();
  assert.equal(g.diff.file.path, "one.txt");
  assert.equal(g.diff.left, "HEAD");
  assert.equal(g.diff.right, "working copy");
  assert.equal(g.diff.changes, 1);
});

test("cherry-pick is disabled on the local row and never reaches git", async () => {
  const v = await openWindow(), g = v.gw;
  assert.equal(g.picked, LOCAL);
  assert.equal(g.canCherryPick, false);
  v.gitCherryPick(cx());
  assert.ok(!H.execs.some(([, a]) => a[2] === "cherry-pick"));
});

test("a request with a file opens on that dir and file and lands on its local diff", async () => {
  const v = made(); v.focusedProjectId = () => "p";
  H.shared[GIT_REQ] = { at: Date.now(), dir: "/repo", file: "/repo/one.txt" };
  v.gitRequestTick();
  const spec = H.opened[0];
  assert.equal(spec.props.dir, "/repo");
  assert.equal(spec.props.file, "/repo/one.txt");
  const w = await openWindow({ dir: spec.props.dir, file: spec.props.file });
  assert.equal(w.gw.picked, LOCAL);
  assert.equal(w.gw.diff.file.path, "one.txt");
  assert.equal(w.gw.diff.left, "HEAD");
});

test("a request without dir or file keeps the toggle behaviour of the git key", () => {
  const v = made(); v.focusedProjectId = () => "p";
  H.shared[GIT_REQ] = { at: Date.now() };
  v.gitRequestTick();
  assert.equal(H.opened.length, 1);
  assert.equal(H.opened[0].props.file, undefined);
  assert.equal(H.opened[0].props.dir, "/project");
  v.gitId = "ov1";
  H.shared[GIT_REQ] = { at: Date.now() + 1 };
  v.gitRequestTick();
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.shared[GIT_CLOSED], undefined);
});
