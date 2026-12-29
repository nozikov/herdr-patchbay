import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { REPO, WT, WT2, PORCELAIN, R, hostGit } from "./worktree-fake-git.mjs";

const { default: Patchbay } = await import("../main.js");
const { waitGone } = await import("../roles/finish.js");
const tr = (key, params) => t("ru", key, params);

let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  notify() {}, sleep: () => new Promise((r) => setImmediate(r)), stop_propagation() {} });
async function settle() {
  for (let i = 0; i < 80; i++) {
    await new Promise((r) => setImmediate(r));
    if (!spawned.length) continue;
    const now = spawned;
    spawned = [];
    await Promise.all(now);
  }
}
const removals = () => H.execs.filter(([c, a]) => c === "git" && (a.includes("remove") || a.includes("-D")));
beforeEach(() => { spawned = []; resetHost(); });

function sleepCounter() {
  const slept = [];
  return { slept, cx: { sleep: async (ms) => { slept.push(ms); } } };
}

test("waitGone: the closed session's agent is polled every AGENT_GONE_POLL_MS for at most AGENT_GONE_WAIT_MS, then counts as still there", async () => {
  H.terminals = [{ address: "a1", state: "live" }];
  const { slept, cx } = sleepCounter();
  assert.equal(await waitGone({ address: "a1" }, cx), false);
  assert.ok(slept.every((ms) => ms === 150));
  assert.equal(slept.length * 150, 6000);
});

test("waitGone: a terminal Herdr no longer shows as live counts as gone, and so does a session with no address", async () => {
  H.terminals = [{ address: "a1", state: "exited" }];
  const { slept, cx } = sleepCounter();
  assert.equal(await waitGone({ address: "a1" }, cx), true);
  H.terminals = [{ address: "a1" }];
  assert.equal(await waitGone({ address: null }, cx), true);
  assert.deepEqual(slept, []);
});

test("waitGone: a terminal with no state word yet is still live, and its going ends the wait at the next poll", async () => {
  H.terminals = [{ address: "a1" }];
  let polls = 0;
  const cx = { sleep: async () => { polls++; if (polls === 2) H.terminals = []; } };
  assert.equal(await waitGone({ address: "a1" }, cx), true);
  assert.equal(polls, 2);
});

function listCopy(project, exec = hostGit(), sessions = []) {
  resetHost({ exec, home: "/h", props: { role: "worktrees", lang: "ru", dark: true, overlay: "ovL", project, sessions } });
  const v = new Patchbay();
  v.init({}, mkcx());
  return v;
}

test("main list: a project folder that is not a repo (or not there) lists nothing of its own, nor does a repo git cannot even be asked about, and the other repos still list", async () => {
  const git = hostGit({ "worktree list": (dir) => {
    if (dir === "/gone/repo") throw new Error("no such folder");
    return dir === REPO ? R(0, PORCELAIN) : R(128);
  } });
  const busyAll = [WT, WT2, "/wt/repo/locked", "/wt/repo/gone"].map((dir, i) => ({ id: `s${i}`, name: `A${i}`, dir, state: "working" }));
  const v = listCopy({ id: "p1", name: "proj", folder: "/not/a/repo", repos: ["/gone/repo", REPO] }, git, busyAll);
  await settle();
  assert.deepEqual(v.wl.items.map((x) => x.path), [WT, WT2, "/wt/repo/locked", "/wt/repo/gone"]);
  assert.equal(v.wl.loading, false);
});

test("main list: Remove on a row that was clean checks it again first, so changes made since the list stop it and nothing is removed", async () => {
  let dirty = false;
  const v = listCopy({ id: "p1", name: "proj", folder: REPO, repos: [] }, hostGit({ status: (dir) => R(0, dirty && dir === WT ? " M a\n" : "") }));
  await settle();
  const item = v.wl.items.find((x) => x.path === WT);
  assert.ok(v.wlGroups()[0].rows.some((r) => r.id === item.id), "clean when listed");
  dirty = true;
  assert.equal(await v.wlRemoveOne(item), false);
  assert.deepEqual(removals(), []);
  assert.equal(v.wl.error, tr("wt.error.changed"));
});
