import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { projectChoices } from "../lib/new-session.js";
import { t } from "../lib/i18n.js";

const { default: Patchbay } = await import("../main.js");
const { PARK_REQ } = await import("../roles/shared.js");
const { SESSION_SETTINGS_WIDTH } = await import("../ui/session-settings.js");

const NOW = Date.UTC(2026, 10, 23, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const CONFIG = parseConfig(JSON.stringify({ worlds: [{ id: "sh", name: "Ashdown", projects: [{ id: "shop", name: "patrons", folder: "/h/shop" },
  { id: "gw", name: "prints-gateway", folder: "/h/gw" }] }] }), "/h");
const SESSION = { id: "s1", name: "Афиша событий", state: "idle", program: null, branch: "feature/AB-2039-bookmarks", task: "AB-2039",
  guessed: true, projectId: "shop" };
const cx = { notify() {}, spawn() {}, stop_propagation() {}, timer: { every() {}, after: (_ms, f) => f() } };

beforeEach(() => resetHost({ home: "/h", props: { role: "sessionSettings", overlay: "ovS", session: SESSION, choices: projectChoices(CONFIG), lang: "ru", dark: true } }));

function window() {
  const v = new Patchbay();
  v.init({}, cx);
  return v;
}

test("settings window: opens with the cursor in the name, the session's values in the fields, and draws", () => {
  const v = window();
  assert.equal(v.ss.focus, "name");
  assert.ok(v.ss.inputs.name.focusAsked >= 1);
  assert.equal(v.ss.inputs.task.value(), "AB-2039");
  const m = v.ssModel();
  assert.deepEqual([m.taskGuessed, m.changed, m.project.name], [true, false, "patrons"]);
  assert.ok(v.render());
});

test("settings window: Enter with nothing changed sends nothing and stays open", () => {
  const v = window();
  v.ss.inputs.name.fire("submit", cx);
  assert.equal(H.shared[PARK_REQ], undefined);
  assert.deepEqual(H.closed, []);
});

test("settings window: a new task is sent alone and the window closes; the guess mark goes", () => {
  const v = window();
  v.ss.inputs.task.set_value(" AB-2047 ");
  assert.equal(v.ssModel().taskGuessed, false);
  v.ss.inputs.task.fire("submit", cx);
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: "s1", kind: "settings", task: "AB-2047" });
  assert.deepEqual(H.closed, ["ovS"]);
});

test("settings window: an emptied task is sent as an empty key", () => {
  const v = window();
  v.ss.inputs.task.set_value("");
  v.ssSave();
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: "s1", kind: "settings", task: "" });
});

test("settings window: a project picked from the list (or the first found by Enter) is sent", () => {
  const v = window();
  v.ssToggleList(cx);
  assert.equal(v.ss.focus, "find");
  v.ss.inputs.find.set_value("gate");
  v.ss.inputs.find.fire("submit", cx);
  assert.deepEqual([v.ss.projectId, v.ss.list], ["gw", null]);
  v.ssSave();
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: "s1", kind: "settings", projectId: "gw" });
});

test("settings window: Escape first closes the open list, then the window, with no request", () => {
  const v = window();
  v.ssToggleList(cx);
  v.ssKeys({ keystroke: "escape" }, cx);
  assert.deepEqual([v.ss.list, H.closed], [null, []]);
  v.ssKeys({ keystroke: "escape" }, cx);
  assert.deepEqual(H.closed, ["ovS"]);
  assert.equal(H.shared[PARK_REQ], undefined);
});

test("settings window: the open project list floats over the window in a popup, and a press beside it closes it", () => {
  const v = window();
  v.ssToggleList(cx);
  reset();
  v.render();
  assert.ok(state.ids.includes("pb-new-project-pop"), "the list sits in a popup under the field");
  assert.ok(state.ids.includes("pb-new-project-list"));
  state.on["pb-new-project-list"].on_mouse_down_out({ position: { x: 3, y: 4 } }, cx);
  assert.equal(v.ss.list, null, "a press beside the list closes it");
});

test("settings window: the task title comes from the tracker snapshot", () => {
  const v = window();
  v.ss.issues = [{ key: "AB-2047", title: "Пени за просрочку" }];
  v.ss.inputs.task.set_value("ab-2047");
  assert.equal(v.ssModel().taskTitle, "Пени за просрочку");
});

test("a coordinator's settings window has no project field: it belongs to its world", () => {
  H.props = { ...H.props, session: { ...SESSION, fixedProject: true } };
  const fixed = window();
  reset();
  fixed.render();
  assert.ok(!state.texts.includes(t("ru", "new.project")));
  H.props = { ...H.props, session: SESSION };
  const plain = window();
  reset();
  plain.render();
  assert.ok(state.texts.includes(t("ru", "new.project")));
});

function owner(store, sessions) {
  const calls = [];
  const v = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store,
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false, boot: NOW - 1000 });
  v.sessions = () => sessions;
  for (const name of ["publish", "flush"]) v[name] = () => { calls.push(name); };
  return { v, calls, cx: { notify() { calls.push("notify"); }, spawn(f) { return f(cx); } } };
}

test("sidebar: the menu item opens the window with the session's own values; a task from the branch is marked as guessed", () => {
  const { v } = owner({ version: 1, records: {} }, [{ id: "s1", name: "Афиша", state: "idle", branch: "feature/AB-2039-x", task: "AB-2039", projectId: "shop" }]);
  v.menuAct({ name: "sessionSettings", id: "s1" }, cx);
  const spec = H.opened.at(-1);
  assert.equal(spec.width, SESSION_SETTINGS_WIDTH);
  assert.equal(spec.props.role, "sessionSettings");
  assert.deepEqual(spec.props.session, { id: "s1", name: "Афиша", state: "idle", program: null, branch: "feature/AB-2039-x", task: "AB-2039", guessed: true, projectId: "shop" });
  assert.equal(spec.props.choices[0].projects.length, 2);
});

test("sidebar: a settings request changes the record and is saved", () => {
  const { v, calls, cx: ocx } = owner({ version: 1, records: { s1: { name: "Афиша", task: "AB-2039" } } }, []);
  v.parkRequest({ at: NOW, id: "s1", kind: "settings", task: "", projectId: "gw" }, ocx);
  assert.deepEqual([v.store.records.s1.noTask, v.store.records.s1.task, v.store.records.s1.projectId], [true, null, "gw"]);
  assert.ok(calls.includes("notify"));
});
