import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseTasks, serializeTasks, emptySnapshot, refreshDue, mergeFetch, mergeEpics, remotesDue, remoteFolders, stateOf, dropSource, failSources,
} from "../lib/tasks-store.js";

const MIN = 60000;
const jira = (key) => ({ source: "jira", key });
const gl = (id) => ({ source: "gitlab", id });
const src = (at, o = {}) => ({ at, error: null, connected: true, ...o });
const epic = (ref, o = {}) => ({ ref, source: ref.split(":")[0], key: ref.slice(ref.indexOf(":") + 1), title: "T", url: "u", at: 5, error: null,
  items: [{ key: "AB-10", title: "a" }], ...o });

test("parseTasks: the file is a cache, so a missing, truncated or other-version file is an empty snapshot", () => {
  const good = { version: 1, at: 5, sources: { jira: src(5) }, issues: [jira("AB-1")], mrs: [gl("g1")],
    remotes: { at: 3, map: { "/a": "h/g/p" }, key: "/a" }, seen: { at: 4, mrs: { g1: { head: "h", notes: 2 } }, issues: ["AB-1"] },
    epics: { "jira:AB-9": epic("jira:AB-9") } };
  assert.deepEqual(parseTasks(serializeTasks(good)), good);
  const empty = emptySnapshot();
  for (const bad of [null, undefined, "", "{", JSON.stringify(good).slice(0, 40), "[]", "null", JSON.stringify({ ...good, version: 2 }), JSON.stringify({ at: 1 })]) {
    assert.deepEqual(parseTasks(bad), empty, String(bad).slice(0, 30));
  }
  assert.deepEqual(empty.seen, { at: null, mrs: {}, issues: [] });
  const p = parseTasks(JSON.stringify({ ...good, issues: [jira("A-1"), { source: "evil" }, 5], mrs: "x", sources: { jira: 7, gitlab: src(1) } }));
  assert.deepEqual(p.issues, [jira("A-1")], "junk issues inside a good file are dropped, not trusted");
  assert.deepEqual(p.mrs, [], "junk mrs inside a good file are dropped");
  assert.deepEqual(Object.keys(p.sources), ["gitlab"], "a junk source inside a good file is dropped");
});

test("refreshDue: manual mode only on request; 15 min timer; a request older than the snapshot is ignored", () => {
  const snap = { at: 1000 * MIN };
  const cfg = (refresh) => ({ trackers: { refresh } });
  assert.equal(refreshDue(snap, cfg(15), 1000 * MIN + 14 * MIN, null), false);
  assert.equal(refreshDue(snap, cfg(15), 1000 * MIN + 15 * MIN, null), true);
  assert.equal(refreshDue(snap, cfg(5), 1000 * MIN + 5 * MIN, undefined), true);
  assert.equal(refreshDue(snap, cfg(5), 1000 * MIN + 4 * MIN, null), false);
  assert.equal(refreshDue(snap, cfg(0), 1000 * MIN + 999 * MIN, null), false, "manual: never by the timer");
  assert.equal(refreshDue(snap, cfg(0), 1000 * MIN + 1, { at: 1000 * MIN + 1 }), true, "manual: a request");
  assert.equal(refreshDue(snap, cfg(15), 1000 * MIN + 1, { at: 1000 * MIN + 1 }), true, "a request beats the timer");
  assert.equal(refreshDue(snap, cfg(0), 1000 * MIN + 5, { at: 1000 * MIN - 1 }), false, "older than the snapshot");
  assert.equal(refreshDue(snap, cfg(0), 1000 * MIN + 5, { at: 1000 * MIN }), false, "equal is not newer");
  assert.equal(refreshDue(snap, cfg(0), 1, { at: "x" }), false);
  assert.equal(refreshDue(emptySnapshot(), cfg(15), 20 * MIN, null), true, "no snapshot yet");
});

test("mergeFetch: a failed source keeps its items, a replaced one swaps them, a disconnected one drops them", () => {
  const prev = { sources: { jira: src(1, { okAt: 1 }), gitlab: src(1, { okAt: 1 }), github: src(1, { okAt: 1 }) },
    issues: [jira("OLD-1"), { source: "github", key: "o/n#1" }], mrs: [gl("old")] };
  const m = mergeFetch(prev, { issues: [jira("NEW-1")], mrs: [], sources: { jira: src(9), gitlab: src(9, { error: "timed out" }), github: src(9, { connected: false, error: "gh not found" }) } });
  assert.deepEqual(m.issues, [jira("NEW-1")]);
  assert.deepEqual(m.mrs, [gl("old")]);
  assert.deepEqual(m.sources.jira, { at: 9, error: null, connected: true, okAt: 9 });
  assert.deepEqual(m.sources.gitlab, { at: 9, error: "timed out", connected: true, okAt: 1 });
  assert.deepEqual(m.sources.github, { at: 9, error: "gh not found", connected: false, okAt: 1 });
});

test("remotesDue: `git remote` is read again after an hour or when the folders change; remoteFolders, stateOf (connected and the last error per source, nothing else), dropSource", () => {
  const cfg = { worlds: [{ projects: [{ folder: "/b", repos: ["/c", "/b"] }, { folder: "/a" }, { folder: "" }] }] };
  assert.deepEqual(remoteFolders(cfg), ["/a", "/b", "/c"]);
  const r = { at: 1000, map: {}, key: "/a\n/b\n/c" };
  assert.equal(remotesDue(r, ["/a", "/b", "/c"], 1000 + 3599000), false);
  assert.equal(remotesDue(r, ["/a", "/b", "/c"], 1000 + 3600000), true);
  assert.equal(remotesDue(r, ["/a", "/b"], 2000), true, "folders changed");
  assert.equal(remotesDue({ at: 0, map: {}, key: "" }, [], 5), true, "never read");
  const s = stateOf({ at: 7, sources: { jira: src(7, { error: "x" }) } }, { boot: 1, busy: true, connected: { jira: true }, badge: 2 });
  assert.deepEqual(s, { boot: 1, at: 7, busy: true, badge: 2, sources: { jira: { connected: true, error: "x" }, gitlab: { connected: false, error: null }, github: { connected: false, error: null } } });
  const d = dropSource({ sources: { jira: src(1) }, issues: [jira("A-1"), { source: "github", key: "k" }], mrs: [] }, "jira", 5);
  assert.deepEqual(d.issues, [{ source: "github", key: "k" }]); assert.deepEqual(d.sources.jira, { at: 5, error: null, connected: false });
});

test("parseTasks and mergeFetch is byte-equal to the base over its seeded inputs", async () => {
  const { snapshot } = await import("./tasks-store-snapshot.mjs");
  const base = JSON.parse(readFileSync(new URL("./fixtures/tasks-store-json.json", import.meta.url), "utf8"));
  const now = snapshot();
  for (const k of Object.keys(base)) {
    assert.equal(now[k].length, base[k].length, k);
    now[k].forEach((v, i) => assert.equal(v, base[k][i], `${k} case ${i}`));
  }
});

test("mergeFetch: a source not in the answer keeps its state and items as they were", () => {
  const prev = { sources: { jira: src(1, { okAt: 1 }), gitlab: src(1, { error: "x" }) }, issues: [jira("A-1")], mrs: [gl("g")] };
  const m = mergeFetch(prev, { issues: [], mrs: [], sources: {} });
  assert.deepEqual(m, { sources: prev.sources, issues: [jira("A-1")], mrs: [gl("g")] });
});

test("dropSource and failSources keep the last good refresh time (okAt); failSources moves `at`, so the timer waits a full period", () => {
  const snap = { at: 1, sources: { jira: src(1, { okAt: 1 }) }, issues: [jira("A-1")], mrs: [] };
  assert.deepEqual(dropSource(snap, "jira", 5).sources.jira, { at: 5, error: null, connected: false, okAt: 1 });
  const f = failSources(snap, ["jira", "gitlab"], 5);
  assert.deepEqual(f.sources, { jira: { at: 5, error: "refresh failed", connected: true, okAt: 1 }, gitlab: { at: 5, error: "refresh failed", connected: true } });
  assert.deepEqual([f.at, f.issues], [5, [jira("A-1")]]);
});

test("parseTasks: epics round-trip and junk epics or items are dropped", () => {
  assert.deepEqual(emptySnapshot().epics, {});
  const good = epic("github:o/r#4", { error: "gh failed" });
  const text = JSON.stringify({ version: 1, epics: {
    "github:o/r#4": { ...good, items: [...good.items, { key: 5 }, "x", null, { title: "no key" }] },
    "jira:AB-1": "x", "jira:AB-2": { ...epic("jira:AB-2"), items: "no" }, "jira:AB-3": { ...epic("jira:AB-3"), title: 7 },
    "jira:AB-4": epic("jira:AB-5"), "jira:AB-6": { ...epic("jira:AB-6"), error: 3 }, "jira:AB-7": { ...epic("jira:AB-7"), at: "x" },
  } });
  assert.deepEqual(parseTasks(text).epics, { "github:o/r#4": good });
  assert.deepEqual(parseTasks(JSON.stringify({ version: 1, epics: [epic("jira:AB-1")] })).epics, {});
  assert.deepEqual(parseTasks(JSON.stringify({ version: 1 })).epics, {});
});

test("mergeEpics: a fetched epic replaces the cached one, a missing one keeps the cache, an unpinned one disappears", () => {
  const prev = { "jira:AB-1": epic("jira:AB-1"), "jira:AB-2": epic("jira:AB-2"), "jira:AB-3": epic("jira:AB-3") };
  const fresh = epic("jira:AB-1", { title: "new" });
  assert.deepEqual(mergeEpics(prev, { "jira:AB-1": fresh, "jira:AB-9": epic("jira:AB-9") }, ["jira:AB-1", "jira:AB-2"]),
    { "jira:AB-1": fresh, "jira:AB-2": prev["jira:AB-2"] });
  assert.deepEqual(mergeEpics(prev, null, ["jira:AB-3"]), { "jira:AB-3": prev["jira:AB-3"] });
  assert.deepEqual(mergeEpics(undefined, {}, ["jira:AB-1"]), {});
  assert.deepEqual(mergeEpics(prev, {}, undefined), {});
});
