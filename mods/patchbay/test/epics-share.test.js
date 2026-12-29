import { test } from "node:test";
import assert from "node:assert/strict";
import { epicsShare, epicsCached } from "../lib/epics-share.js";

const REF = "github:acme/shop-backend#428";
const CONFIG = { worlds: [{ id: "w", name: "W", hue: 250, projects: [{ id: "be", name: "backend", folder: "/r/backend", repos: [], worktreeRoots: [] }] }],
  trackers: { epics: [REF] } };
const item = (n, title, done = false) => ({ key: `acme/shop-backend#${n}`, repo: "acme/shop-backend", title, url: `https://github.com/acme/shop-backend/issues/${n}`,
  done, status: done ? "closed" : "open", type: "", parent: null, assignee: null, deps: [], updatedAt: 1 });
const EPIC = { ref: REF, source: "github", key: "acme/shop-backend#428", title: "Holds", url: "https://github.com/acme/shop-backend/issues/428", at: 5, error: null,
  items: [item(1, "Form", true), item(2, "Mail"), item(3, "Limits")] };
const SNAP = { epics: { [REF]: EPIC }, remotes: { map: { "/r/backend": "github.com/acme/shop-backend" } }, mrs: [] };
const ROW = { id: "s1", tab: "t1", task: "acme/shop-backend#2", state: "working", cwd: "/r/backend", projectId: "be" };

test("the sidebar publishes each pinned epic: its title, done of all, url, subtasks in order and the rows bound to a session", () => {
  const { epics, boot } = JSON.parse(JSON.stringify(epicsShare(SNAP, { config: CONFIG, rows: [ROW], boot: 7 })));
  assert.equal(boot, 7);
  const e = epics[REF];
  assert.deepEqual([e.built.title, e.built.done, e.built.all, e.built.loaded, e.built.url], ["Holds", 1, 3, true, EPIC.url]);
  assert.deepEqual(e.items.map((i) => [i.key, i.done]), [["acme/shop-backend#1", true], ["acme/shop-backend#2", false], ["acme/shop-backend#3", false]]);
  const rows = [...e.built.groups.need, ...e.built.groups.auto];
  assert.deepEqual(rows.filter((r) => r.session).map((r) => r.id), ["acme/shop-backend#2"]);
});

test("no snapshot, no config or no pinned epic publishes no epics", () => {
  assert.deepEqual(epicsShare(null, { config: CONFIG, rows: [], boot: 1 }).epics, {});
  assert.deepEqual(epicsShare(SNAP, { config: null, rows: [], boot: 1 }).epics, {});
  assert.deepEqual(epicsShare(SNAP, { config: { ...CONFIG, trackers: { epics: [] } }, rows: [], boot: 1 }).epics, {});
});

test("the tick reuses the published epics while the snapshot, config, rows and boot are the same; any change rebuilds", () => {
  const cache = {};
  const first = epicsCached(cache, SNAP, { config: CONFIG, rows: [ROW], boot: 1 });
  assert.equal(epicsCached(cache, SNAP, { config: CONFIG, rows: [{ ...ROW }], boot: 1 }), first);
  const moved = epicsCached(cache, SNAP, { config: CONFIG, rows: [{ ...ROW, state: "waiting" }], boot: 1 });
  assert.notEqual(moved, first);
  assert.notEqual(epicsCached(cache, { ...SNAP }, { config: CONFIG, rows: [{ ...ROW, state: "waiting" }], boot: 1 }), moved);
});
