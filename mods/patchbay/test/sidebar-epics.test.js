import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetHost, H } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { emptySnapshot, serializeTasks } from "../lib/tasks-store.js";

const { default: Patchbay } = await import("../main.js");

const MAIL_LOOK_MS = 900, TASKS_STATE = "patchbay.tasks.state";
const dir = mkdtempSync(join(tmpdir(), "pb-side-epics-"));
const file = join(dir, "data", "patchbay", "tasks.json");
after(() => rmSync(dir, { recursive: true }));

const REF = "github:acme/shop-backend#428";
const CONFIG = parseConfig(JSON.stringify({
  worlds: [{ id: "prod", name: "Prod", hue: 250, projects: [{ id: "be", name: "Backend", folder: "/r/backend" }] }],
  trackers: { epics: [REF] },
}), "/h");
const EPIC = { ref: REF, source: "github", key: "acme/shop-backend#428", title: "Self-service holds", url: "", at: 5, error: null,
  items: [{ key: "acme/shop-backend#559", repo: "acme/shop-backend", title: "Codes", url: "", done: false }] };
const writeSnapshot = (epics) => writeFileSync(file, serializeTasks({ ...emptySnapshot(), at: 7,
  remotes: { at: 1, map: { "/r/backend": "github.com/acme/shop-backend" }, key: "/r/backend" }, epics }));

const SESSION = { id: "s1", agent: "claude", name: "codes", task: "#559", worldId: "prod", projectId: "be", cwd: "/r/backend", cwdExists: true,
  branch: null, lastAt: 1, state: "waiting", blocking: false, position: "tab", archived: false, children: [], question: null };

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  resetHost({ appHome: dir });
});

function sidebarCopy() {
  const v = Object.create(Patchbay.prototype);
  v.role = "sidebar";
  const timers = [], spawned = [];
  const cx = { spawn: (f) => { spawned.push(f); }, notify() {}, timer: { every: (ms, f) => timers.push([ms, f]), after() {} } };
  v.initSidebar(cx);
  spawned.length = 0;
  const tick = async () => {
    for (const [ms, f] of timers) if (ms === MAIL_LOOK_MS) f(cx);
    const now = spawned.splice(0);
    await Promise.all(now.map((f) => f(cx)));
    return now.length;
  };
  v.config = CONFIG;
  v.store = { records: {} };
  v.sessions = () => [SESSION];
  return { v, tick };
}

const groupsOf = (v) => v.model().sidebar.worlds.flatMap((w) => w.projects.flatMap((p) => p.items.filter((i) => i.kind === "group")));

test("the sidebar reads the epics from tasks.json once at start, and again only when the keys copy publishes a new snapshot", async () => {
  writeSnapshot({});
  const { v, tick } = sidebarCopy();
  assert.equal(await tick(), 1, "read at start");
  assert.deepEqual(groupsOf(v), [], "no epic yet: no group for one session");
  writeSnapshot({ [REF]: EPIC });
  assert.equal(await tick(), 0, "the same snapshot is not read again");
  H.shared[TASKS_STATE] = { at: 9 };
  assert.equal(await tick(), 1, "a new snapshot is read");
  assert.deepEqual(groupsOf(v).map((g) => [g.task, g.title, g.sessions.map((s) => s.id)]), [["#428", "Self-service holds", ["s1"]]]);
});

test("the status view does not see the epic", async () => {
  writeSnapshot({ [REF]: EPIC });
  const { v, tick } = sidebarCopy();
  await tick();
  assert.equal(groupsOf(v).length, 1);
  const status = v.model().status;
  assert.equal(JSON.stringify(status).includes("Self-service holds"), false);
});
