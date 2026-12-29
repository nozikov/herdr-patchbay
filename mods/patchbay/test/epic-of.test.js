import { test } from "node:test";
import assert from "node:assert/strict";
import { withEpicGroups } from "../lib/epic-of.js";

const CONFIG = {
  worlds: [{ id: "prod", name: "Prod", hue: 250, projects: [
    { id: "be", name: "Backend", folder: "/r/backend" },
    { id: "app", name: "App", folder: "/r/app" },
    { id: "ops", name: "Ops", folder: "/r/ops" },
  ] }],
  trackers: { epics: ["github:acme/shop-backend#428", "jira:AB-10"] },
};
const REMOTES = { "/r/backend": "github.com/acme/shop-backend", "/r/app": "github.com/acme/shop-app", "/r/ops": "github.com/acme/ops" };

const ghItem = (key, done = false) => ({ key, repo: key.split("#")[0], title: key, done });
const EPIC = { ref: "github:acme/shop-backend#428", source: "github", key: "acme/shop-backend#428", title: "[Core] Epic: Self-service holds (phase 1)", at: 5,
  items: [ghItem("acme/shop-backend#559"), ghItem("acme/shop-app#370"), ghItem("acme/shop-backend#555", true)] };
const JIRA = { ref: "jira:AB-10", source: "jira", key: "AB-10", title: "Loans", at: 5, items: [{ key: "AB-11", title: "Box", done: false }] };
const SNAP = { epics: { [EPIC.ref]: EPIC, [JIRA.ref]: JIRA }, remotes: { map: REMOTES } };

const S = (id, projectId, task, cwd = `/r/${projectId}`) => ({ id, projectId, task, cwd });
const epicOf = (session, snap = SNAP, config = CONFIG) => withEpicGroups([session], snap, config)[0].epic;

test("a session on an item of a pinned epic in its own project's repo stands under the epic's #N and short name", () => {
  assert.deepEqual(epicOf(S("a", "be", "#559")), { key: "#428", name: "Self-service holds" });
  assert.deepEqual(epicOf(S("b", "be", "acme/shop-backend#559")), { key: "#428", name: "Self-service holds" });
});

test("a session in another repo's project names the epic with the short repo name the epic view uses", () => {
  assert.deepEqual(epicOf(S("a", "app", "#370")), { key: "backend#428", name: "Self-service holds" });
});

test("the same number in a project whose repo has no item of the epic is not the epic's", () => {
  assert.equal(epicOf(S("a", "ops", "#559")), undefined);
  assert.equal(epicOf(S("b", "app", "#559")), undefined);
});

test("a session with no task falls back to the number its worktree folder names", () => {
  assert.deepEqual(epicOf(S("a", "be", null, "/w/shop-backend/559-licences")), { key: "#428", name: "Self-service holds" });
  assert.deepEqual(epicOf(S("b", "be", "AB-99", "/w/shop-backend/559-licences")), { key: "#428", name: "Self-service holds" });
});

test("a session on the epic itself and one on a done item both count", () => {
  assert.deepEqual(epicOf(S("a", "be", "#428")), { key: "#428", name: "Self-service holds" });
  assert.deepEqual(epicOf(S("b", "be", "#555")), { key: "#428", name: "Self-service holds" });
});

test("a Jira session belongs by its key, case aside, to an item or the epic itself, in any project", () => {
  assert.deepEqual(epicOf(S("a", "ops", "ab-11")), { key: "AB-10", name: "Loans" });
  assert.deepEqual(epicOf(S("b", "be", "AB-10")), { key: "AB-10", name: "Loans" });
  assert.equal(epicOf(S("c", "be", "AB-12")), undefined);
});

test("an epic's own tab name replaces the tracker's title", () => {
  const config = { ...CONFIG, trackers: { ...CONFIG.trackers, epicNames: { [EPIC.ref]: "Holds" } } };
  assert.deepEqual(epicOf(S("a", "be", "#559"), SNAP, config), { key: "#428", name: "Holds" });
});

test("an epic not yet read shows its key as its name", () => {
  const snap = { ...SNAP, epics: { ...SNAP.epics, [EPIC.ref]: { ...EPIC, title: "", items: [] } } };
  assert.deepEqual(epicOf(S("a", "be", "#428"), snap), { key: "#428", name: "#428" });
});

test("an epic in the snapshot but not pinned is ignored", () => {
  const config = { ...CONFIG, trackers: { epics: ["jira:AB-10"] } };
  assert.equal(epicOf(S("a", "be", "#559"), SNAP, config), undefined);
});

test("when two pinned epics claim one task the first pinned wins", () => {
  const other = { ...EPIC, ref: "github:acme/shop-backend#900", key: "acme/shop-backend#900", title: "Other" };
  const snap = { ...SNAP, epics: { ...SNAP.epics, [other.ref]: other } };
  const first = { ...CONFIG, trackers: { epics: [other.ref, EPIC.ref] } };
  assert.deepEqual(epicOf(S("a", "be", "#559"), snap, first), { key: "#900", name: "Other" });
});

test("with no epic snapshot the sessions come back untouched", () => {
  const sessions = [S("a", "be", "#559")];
  assert.equal(withEpicGroups(sessions, null, CONFIG), sessions);
  assert.equal(withEpicGroups(sessions, { epics: {} }, CONFIG), sessions);
  assert.equal(Object.hasOwn(withEpicGroups(sessions, SNAP, { ...CONFIG, trackers: {} })[0], "epic"), false);
});
