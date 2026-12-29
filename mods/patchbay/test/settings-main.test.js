import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { SIDEBAR_DEFAULT } from "../lib/settings.js";

const { default: Patchbay } = await import("../main.js");
const { sidebarPx } = await import("../roles/settings.js");

const dir = mkdtempSync(join(tmpdir(), "pb-settings-"));
const file = join(dir, "data", "patchbay", "config.json");
const OWN = '{\n  "language": "ru",\n  "density": "compact",\n  "mine": 1,\n  "worlds": []\n}\n';
const herdrFile = join(dir, "settings.json");
const HERDR = '{\n  "zoom": 1,\n  "appearance": "light"\n}\n';
const sidebarAt = (px) => ({ id: "root", children: [{ id: "sidebar", size: { px } }] });
after(() => rmSync(dir, { recursive: true }));

let tasks = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); tasks.push(p); return p; }, timer: { every() {}, after() {} },
  notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (tasks.length) { const now = tasks; tasks = []; await Promise.all(now); } }
const draw = (v) => { reset(); v.render(); };
const click = async (v, id) => { draw(v); assert.ok(state.clicks[id], `${id} takes a click`); state.clicks[id]({}, mkcx()); await settle(); draw(v); };

async function open() {
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  return v;
}

beforeEach(() => {
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  writeFileSync(herdrFile, HERDR);
  rmSync(join(dir, "settings.error"), { force: true });
  writeFileSync(file, OWN);
  resetHost({ appHome: dir, home: "/Users/me", props: { role: "settings", section: "worlds", lang: "en", dark: true, overlay: "ov1" } });
});

test("opens at the asked section, in the config's language", async () => {
  const v = await open();
  draw(v);
  assert.equal(v.st.current, "worlds");
  assert.ok(state.texts.includes(t("ru", "settings.title")));
  assert.ok(state.texts.includes(t("ru", "settings.section.worlds")));
  H.props.section = "nope";
  assert.equal((await open()).st.current, "general");
});

test("Reset General: its config keys, Dark, 288; Undo gives all three back (the same bytes)", async () => {
  H.tree = sidebarAt(300);
  const v = await open();
  await click(v, "pb-set-nav-general");
  await click(v, "pb-set-reset");
  assert.equal(readFileSync(file, "utf8"), '{\n  "mine": 1,\n  "worlds": []\n}\n');
  assert.equal(v.st.config.language, "en");
  assert.ok(state.texts.includes(t("en", "settings.resetDone")));
  assert.equal(readFileSync(herdrFile, "utf8"), '{\n  "zoom": 1,\n  "appearance": "dark"\n}\n', "General's reset also puts Herdr's appearance to Dark");
  assert.deepEqual(H.runs, [["layout.resize", { id: "sidebar", px: 288 }]], "General's reset also puts the sidebar to 288");
  assert.ok(state.clicks["pb-set-undo"], "Undo still offered after Herdr's write");
  H.tree = sidebarAt(288);
  await click(v, "pb-set-undo");
  assert.equal(readFileSync(file, "utf8"), OWN);
  assert.equal(readFileSync(herdrFile, "utf8"), HERDR);
  assert.deepEqual(H.runs.at(-1), ["layout.resize", { id: "sidebar", px: 300 }]);
  assert.equal(v.st.config.language, "ru");
  assert.equal(state.clicks["pb-set-undo"], undefined, "Undo is gone");
});

test("Undo after another change to the file: nothing written, the bar says why", async () => {
  const v = await open();
  await click(v, "pb-set-nav-general");
  await click(v, "pb-set-reset");
  const later = '{\n  "mine": 2\n}\n';
  writeFileSync(file, later);
  await click(v, "pb-set-undo");
  assert.equal(readFileSync(file, "utf8"), later);
  assert.ok(state.texts.includes(t("en", "settings.undoStale")));
  assert.equal(readFileSync(herdrFile, "utf8"), HERDR, "settings.json is still what the reset wrote: put back");
});

test("Herdr refuses the theme (settings.error): the bar says Not saved, the window holds what the file holds now (written, though refused); a reset's Undo stays offered", async () => {
  const v = await open();
  await click(v, "pb-set-nav-general");
  await click(v, "pb-set-reset");
  writeFileSync(join(dir, "settings.error"), "appearance: bad value\n");
  await click(v, "pb-gen-theme-light");
  assert.ok(state.texts.includes(t("en", "settings.error", { error: "appearance: bad value" })));
  assert.equal(v.st.herdrRaw, readFileSync(herdrFile, "utf8"));
  assert.match(v.st.herdrRaw, /"appearance": "light"/);
  assert.ok(state.clicks["pb-set-undo"], "the config Undo is still there");
  await click(v, "pb-set-undo");
  assert.equal(readFileSync(file, "utf8"), OWN);
});

test("a config.json write takes a reset's Undo away, since what the reset wrote is gone, and clears the bar's error", async () => {
  const v = await open();
  await click(v, "pb-set-nav-general");
  await click(v, "pb-set-reset");
  assert.ok(state.clicks["pb-set-undo"]);
  v.st.status = { text: "old", error: true };
  await v.stConfig((raw) => raw.replace('"mine": 1', '"mine": 3'), mkcx());
  draw(v);
  assert.equal(state.clicks["pb-set-undo"], undefined);
  assert.equal(v.st.status, null);
});

test("another section shown takes the bar's status and a reset's Undo away", async () => {
  const v = await open();
  await click(v, "pb-set-nav-general");
  await click(v, "pb-set-reset");
  assert.ok(state.clicks["pb-set-undo"]);
  v.st.status = { text: "Not saved", error: true };
  await click(v, "pb-set-nav-worlds");
  assert.equal(state.clicks["pb-set-undo"], undefined);
  assert.equal(v.st.status, null);
});

test("a write's follow-up (a reset's Undo) runs before the window is drawn again", async () => {
  const v = await open();
  const order = [];
  const logged = () => ({ ...mkcx(), spawn: (f) => { const p = f(logged()); tasks.push(p); return p; }, notify: () => order.push("notify") });
  await v.stSave(async () => ({ ok: true }), logged(), () => order.push("then"));
  assert.deepEqual(order, ["then", "notify"]);
});

test("the folder check runs after the window is first drawn and yields to Herdr each time it has run longer than SLICE_MS", async () => {
  writeFileSync(file, JSON.stringify({ worlds: [{ id: "w", name: "W", hue: 305, projects: [
    { id: "a", name: "A", folder: join(dir, "one") }, { id: "b", name: "B", folder: join(dir, "two") }] }] }));
  const order = [];
  const realNow = Date.now;
  let fakeNow = realNow();
  Date.now = () => fakeNow;
  H.exec = async (command) => { if (command === "test") { order.push("test -d"); fakeNow += 16; } return { code: 1, stdout: "", stderr: "" }; };
  let v = null;
  const logged = () => ({ ...mkcx(), spawn: (f) => { const p = f(logged()); tasks.push(p); return p; },
    notify: () => order.push(v?.st?.loaded ? "draw after read" : "notify"), sleep: async () => { order.push("sleep"); } });
  try {
    v = new Patchbay();
    v.init({}, logged());
    await settle();
  } finally { Date.now = realNow; }
  const firstCheck = order.indexOf("test -d");
  assert.ok(order.slice(0, firstCheck).includes("draw after read"), "drawn after the read, before the first folder is looked at");
  assert.deepEqual(order.slice(firstCheck), ["test -d", "sleep", "test -d", "sleep", "draw after read"]);
});

test("another copy's write (a CONFIG_SIGNAL newer than the window's start) reads config.json again on the tick; one from before it opened does not", async () => {
  const ticks = [];
  const timed = () => ({ ...mkcx(), timer: { every(_ms, f) { ticks.push(f); }, after() {} } });
  H.shared["patchbay.config"] = { at: 5 };
  const v = new Patchbay();
  v.init({}, timed());
  await settle();
  writeFileSync(file, OWN.replace('"ru"', '"en"'));
  for (const f of ticks) f(timed());
  await settle();
  assert.equal(v.st.config.language, "ru");
  H.shared["patchbay.config"] = { at: Date.now() };
  for (const f of ticks) f(timed());
  await settle();
  assert.equal(v.st.config.language, "en");
});

test("the window's sidebar width: the one the keys copy brings back while the rail is on, else the layout's, else SIDEBAR_DEFAULT, rounded", () => {
  assert.equal(sidebarPx(300.4, 76), 300);
  assert.equal(sidebarPx(null, 263.6), 264);
  assert.equal(sidebarPx(undefined, undefined), Math.round(SIDEBAR_DEFAULT));
});

test("Shortcuts: Reset section is off and writes nothing", async () => {
  H.props.section = "shortcuts";
  const v = await open();
  draw(v);
  assert.equal(state.clicks["pb-set-reset"], undefined);
  assert.equal(readFileSync(file, "utf8"), OWN);
});

test("Open config file: Files in the panel, the request posted, the window closed so the panel is seen; no panel: a note in the bottom bar", async () => {
  const v = await open();
  await click(v, "pb-set-open");
  assert.deepEqual(H.runs, []);
  assert.deepEqual(H.closed, []);
  assert.ok(state.texts.includes(t("ru", "settings.nopanel")));
  H.tree = { id: "root", children: [{ id: "panel", hidden: true, children: [
    { id: "panel-body", type: "stack", active: "changes", children: [{ id: "files" }, { id: "changes" }] }] }] };
  await click(v, "pb-set-open");
  assert.deepEqual(H.runs, [["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }], ["patchbay-files.take-open", undefined]]);
  assert.equal(H.shared["patchbay.files.open"].path, file);
  assert.deepEqual(H.closed, ["ov1"]);
});

test("close: the keys copy is told, and section state is released two levels down", async () => {
  const v = await open();
  let n = 0;
  const r = { release: () => n++ };
  v.st.states.general = { one: r, inputs: { a: r, b: r }, open: "x", list: null };
  v.close();
  assert.equal(n, 3);
  assert.deepEqual(H.shared["patchbay.settings.closed"], { id: "ov1" });
});

test("⌘, in the keys copy: a modal frameless 896 × 608 dialog; again: closed; after it closed: opened again", () => {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { settingsId: null, config: null });
  k.openSettings("chat");
  assert.equal(H.opened.length, 1);
  const o = H.opened[0];
  assert.deepEqual({ ...o, props: undefined }, { mod: "patchbay", kind: "dialog", modal: true, frame: "none", width: 896, height: 608, props: undefined });
  assert.equal(o.props.role, "settings");
  assert.equal(o.props.section, "chat");
  k.openSettings(null);
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(H.opened.length, 1);
  k.openSettings(null);
  H.shared["patchbay.settings.closed"] = { id: "ov2" };
  k.openSettings(null);
  assert.equal(H.opened.length, 3, "the closed one is not closed again");
});

test("General in the window: Theme writes only Herdr's appearance; the width resizes, or with the rail on is remembered", async () => {
  writeFileSync(herdrFile, '{\n  "zoom": 1,\n  "appearance": "dark"\n}\n');
  H.props.section = "general";
  H.tree = sidebarAt(300);
  const v = await open();
  draw(v);
  assert.equal(v.st.states.general.inputs.width.value(), "300", "the field shows the sidebar's width");
  H.tree = sidebarAt(310);
  draw(v);
  assert.equal(v.st.states.general.inputs.width.value(), "310", "a drag shows up while the field is not focused");
  await click(v, "pb-gen-theme-light");
  assert.equal(readFileSync(herdrFile, "utf8"), '{\n  "zoom": 1,\n  "appearance": "light"\n}\n');
  assert.equal(readFileSync(file, "utf8"), OWN, "config.json untouched");
  const width = v.st.states.general.inputs.width;
  width.set_value("320");
  width.fire("submit");
  assert.deepEqual(H.runs, [["layout.resize", { id: "sidebar", px: 320 }]]);
  H.shared["patchbay.sidebar.wide"] = 300;
  draw(v);
  width.set_value("50");
  width.fire("submit");
  assert.equal(H.runs.length, 1, "no resize while the rail is on");
  assert.equal(H.shared["patchbay.sidebar.wide"], 50);
});

test("Worlds in the window: an empty name or a missing folder writes nothing; a good project only adds itself", async () => {
  const WORLD = `{\n  "mine": 1,\n  "worlds": [\n    {\n      "id": "w",\n      "name": "W",\n      "hue": 305,\n      "projects": [\n        {\n          "id": "a",\n          "name": "A",\n          "folder": "${join(dir, "gone")}"\n        }\n      ]\n    }\n  ]\n}\n`;
  writeFileSync(file, WORLD);
  const v = await open();
  draw(v);
  assert.deepEqual(v.st.folders, { [join(dir, "gone")]: false }, "folders looked at after the read");
  assert.ok(state.texts.includes(t("en", "settings.worlds.err.noFolder")), "the missing folder is marked");
  const st = v.st.states.worlds;
  st.inputs.worldName.set_value(" ");
  st.inputs.worldName.fire("submit", mkcx());
  await settle();
  draw(v);
  assert.equal(readFileSync(file, "utf8"), WORLD);
  assert.ok(state.texts.includes(t("en", "settings.worlds.err.name")));
  await click(v, "pb-p-add");
  st.inputs.newName.set_value("B");
  st.inputs.newId.set_value("a");
  st.newFolder = join(dir, "nope");
  await click(v, "pb-p-new-add");
  assert.equal(readFileSync(file, "utf8"), WORLD, "a taken id and a missing folder: nothing written");
  assert.ok(state.texts.includes(t("en", "settings.worlds.err.idTaken")));
  st.inputs.newId.set_value("b");
  st.newFolder = dir;
  await click(v, "pb-p-new-add");
  const written = readFileSync(file, "utf8");
  assert.equal(written, WORLD.replace(`\n        }\n      ]`, `\n        },\n        {\n          "id": "b",\n          "name": "B",\n          "type": "code-product",\n          "folder": "${dir}"\n        }\n      ]`));
  assert.deepEqual(v.st.config.worlds[0].projects.map((p) => p.id), ["a", "b"]);
});

test("Worlds & projects: each project folder is looked at once per read of config.json, however many projects share it", async () => {
  const project = (id) => ({ id, name: id.toUpperCase(), folder: join(dir, "shared") });
  writeFileSync(file, JSON.stringify({ worlds: [{ id: "w", name: "W", hue: 305, projects: [project("a"), project("b")] }] }));
  const v = await open();
  assert.deepEqual(H.execs.filter(([c]) => c === "test"), [["test", ["-d", join(dir, "shared")]]]);
  assert.deepEqual(v.st.folders, { [join(dir, "shared")]: false });
});

const SOUNDS = '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": false,\n    "done": "/x/d.mp3",\n    "volume": 3\n  }\n}\n';

test("Notifications: Play sounds and the files are Herdr's sounds; an MP3 only; Play plays; the link goes to Sidebar", async () => {
  writeFileSync(herdrFile, SOUNDS);
  H.props.section = "notifications";
  const v = await open();
  draw(v);
  assert.ok(state.texts.includes("/x/d.mp3"), "the Done file is shown");
  assert.deepEqual(state.texts.filter((x) => /^settings\./.test(x)), [], "every heading and label is a word, not a locale key");
  await click(v, "pb-notif-enabled");
  assert.equal(readFileSync(herdrFile, "utf8"), SOUNDS.replace('"enabled": false', '"enabled": true'));
  H.pickFiles = () => ["/s/wait.mp3"];
  await click(v, "pb-notif-choose-blocked");
  assert.equal(JSON.parse(readFileSync(herdrFile, "utf8")).sounds.blocked, "/s/wait.mp3");
  assert.equal(H.pickedFiles.at(-1).multiple, false, "the system picker, one file");
  H.pickFiles = () => ["/s/wait.wav"];
  const before = readFileSync(herdrFile, "utf8");
  await click(v, "pb-notif-choose-done");
  assert.equal(readFileSync(herdrFile, "utf8"), before, "not an MP3: nothing written");
  assert.ok(state.texts.includes(t("ru", "settings.notif.err.mp3")), "said in the config's language");
  await click(v, "pb-notif-default-done");
  assert.equal(JSON.parse(readFileSync(herdrFile, "utf8")).sounds.done, undefined, "Default: Herdr's own sound");
  await click(v, "pb-notif-play-blocked");
  assert.deepEqual(H.played, ["blocked"]);
  assert.equal(readFileSync(file, "utf8"), OWN, "config.json untouched");
  await click(v, "pb-notif-highlight");
  assert.equal(v.st.current, "sidebar");
  H.props.section = "notifications";
  const w = await open();
  await click(w, "pb-notif-herdr");
  assert.deepEqual(H.runs.at(-1), ["app.settings", { section: "alerts" }]);
  assert.deepEqual(H.closed, ["ov1"]);
});

test("Reset Notifications: sounds on, no files, other keys kept; Undo gives the bytes back; nothing to reset: no Undo", async () => {
  writeFileSync(herdrFile, SOUNDS);
  H.props.section = "notifications";
  const v = await open();
  await click(v, "pb-set-reset");
  assert.equal(readFileSync(herdrFile, "utf8"), '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": true,\n    "volume": 3\n  }\n}\n');
  assert.equal(readFileSync(file, "utf8"), OWN);
  assert.ok(state.clicks["pb-set-undo"], "Undo offered");
  await click(v, "pb-set-undo");
  assert.equal(readFileSync(herdrFile, "utf8"), SOUNDS);
  writeFileSync(herdrFile, '{\n  "sounds": {\n    "enabled": true\n  }\n}\n');
  const w = await open();
  await click(w, "pb-set-reset");
  assert.equal(state.clicks["pb-set-undo"], undefined, "nothing changed: no Undo");
});

test("Chat: default view, agent (at the root), model and effort written; Default removes the key; Quick phrases is off; a model id that cannot go on the command line (left out of --model) is said under the list and never written", async () => {
  H.props.section = "chat";
  const v = await open();
  await click(v, "pb-chat-view-chat");
  await click(v, "pb-chat-agent-codex");
  await click(v, "pb-chat-model");
  await click(v, "pb-chat-model-sonnet");
  await click(v, "pb-chat-effort-high");
  let saved = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(saved.defaultAgent, "codex");
  assert.deepEqual(saved.chat, { defaultView: "chat", defaultModel: "sonnet", defaultEffort: "high" });
  assert.equal(v.st.config.chat.defaultView, "chat");
  await click(v, "pb-chat-effort-default");
  await click(v, "pb-chat-model");
  await click(v, "pb-chat-model-haiku");
  saved = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual(saved.chat, { defaultView: "chat", defaultModel: "haiku" });
  assert.equal(state.clicks["pb-chat-effort-high"], undefined, "Haiku: no effort to choose");
  assert.equal(state.clicks["pb-chat-quick"], undefined, "Quick phrases: a switch that is off");
  const bad = readFileSync(file, "utf8").replace('"haiku"', '"--dangerously-skip-permissions"');
  writeFileSync(file, bad);
  const w = await open();
  draw(w);
  assert.ok(state.texts.includes(t("ru", "settings.chat.err.model")), "a hand-written id that is not one: said");
  w.st.states.chat.saveModel("a b", {}, mkcx());
  await settle();
  assert.equal(readFileSync(file, "utf8"), bad, "not one: not written");
  await click(v, "pb-set-reset");
  saved = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(saved.defaultAgent, undefined);
  assert.deepEqual(saved.chat, {});
  assert.equal(saved.mine, 1);
});

test("Shortcuts: Herdr's keys, Patchbay's over the global ones; keys.json is the owner's file (any edit makes all of it theirs), so it is never written, Open keys.json only shows it in Files; Keyboard opens Herdr's page", async () => {
  H.props.section = "shortcuts";
  H.keys = [{ section: "global", keys: "cmd-t", action: "tab.new" }, { section: "layout:patchbay", keys: "cmd-t", action: "patchbay.new-now" },
    { section: "layout:patchbay", keys: "cmd-k", action: "patchbay.jump" }];
  const v = await open();
  draw(v);
  assert.ok(state.texts.includes(t("ru", "settings.keys.jump")));
  assert.ok(state.texts.includes("⌘ K") && state.texts.includes("⌘ T"));
  assert.ok(state.texts.includes(t("ru", "settings.keys.none")), "an unbound action says so");
  H.tree = { id: "root", children: [{ id: "panel", children: [
    { id: "panel-body", type: "stack", active: "files", children: [{ id: "files" }, { id: "changes" }] }] }] };
  await click(v, "pb-keys-open");
  assert.equal(H.shared["patchbay.files.open"].path, join(dir, "keys.json"));
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(readFileSync(file, "utf8"), OWN, "nothing written");
  assert.equal(existsSync(join(dir, "keys.json")), false, "keys.json not written");
});

test("a Settings request (the panel column's Settings button) makes the keys copy open the window once (not again while it is open: no toggle, unlike ⌘,)", async () => {
  H.shared["patchbay.settings.request"] = { at: Date.now() };
  const req = H.shared["patchbay.settings.request"];
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { settingsId: null, config: null, settingsReqAt: 0 });
  k.settingsRequestTick();
  assert.equal(H.opened.length, 1);
  assert.equal(H.opened[0].props.role, "settings");
  k.settingsRequestTick();
  assert.equal(H.opened.length, 1, "the same request: nothing");
  H.shared["patchbay.settings.request"] = { at: req.at + 1 };
  k.settingsRequestTick();
  assert.deepEqual(H.closed, [], "a request while it is open does not close it");
  assert.equal(H.opened.length, 1);
  H.shared["patchbay.settings.request"] = { at: Date.now() - 60000 };
  k.settingsReqAt = 0; k.settingsId = null;
  k.settingsRequestTick();
  assert.equal(H.opened.length, 1, "a request from long ago is not acted on");
});

test("Trackers: Connect saves the token through the keychain only, asks for a refresh, leaves it nowhere else; the window learns only a yes or no about a token, never the token", async () => {
  const SECRET = "glpat-MAINSECRET123456";
  let stored = null;
  H.exec = async (command, args) => {
    if (command === "security" && args[0] === "find-generic-password") return stored ? { code: 0, stdout: `${stored}\n`, stderr: "" } : { code: 44, stdout: "", stderr: "" };
    if (command === "sh" && /security -i/.test(args[1] ?? "")) { stored = SECRET; return { code: 0, stdout: "", stderr: "" }; }
    return { code: 0, stdout: "", stderr: "" };
  };
  H.props.section = "trackers";
  const v = await open();
  await settle();
  draw(v);
  assert.equal(v.st.current, "trackers");
  await click(v, "pb-tr-jira-token");
  const field = v.st.states.trackers.inputs.token;
  assert.ok(field);
  field.set_value(SECRET);
  const before = H.shared["patchbay.tasks.refresh"]?.at ?? 0;
  await click(v, "pb-tr-jira-save");
  assert.ok(stored, "the keychain got it");
  assert.equal(field.value(), "");
  assert.equal(v.st.states.trackers.inputs.token, undefined);
  assert.ok((H.shared["patchbay.tasks.refresh"]?.at ?? 0) > before, "a refresh was asked for");
  assert.ok(!JSON.stringify(H.shared).includes(SECRET), "not in a shared value");
  assert.ok(!readFileSync(file, "utf8").includes(SECRET), "not in config.json");
  assert.ok(!JSON.stringify(H.execs).includes(SECRET), "not in a command line");
  assert.ok(!JSON.stringify(v.st.states.trackers).includes(SECRET));
  assert.equal(await v.stCtx({ id: "trackers" }, null).tokens.has("jira"), true);
});

test("Trackers: a half-typed token is cleared when another section is shown and when the window closes", async () => {
  H.props.section = "trackers";
  const v = await open();
  await click(v, "pb-tr-jira-token");
  const field = v.st.states.trackers.inputs.token;
  field.set_value("half-typed-token");
  await click(v, "pb-set-nav-chat");
  assert.equal(field.value(), "");
  await click(v, "pb-set-nav-trackers");
  assert.ok(!state.ids.includes("pb-tr-jira-save"), "the field is closed");
  await click(v, "pb-tr-jira-token");
  const f2 = v.st.states.trackers.inputs.token;
  f2.set_value("half-typed-token");
  let seen = null;
  const rel = f2.release; f2.release = () => { seen = f2.value(); return rel.call(f2); };
  v.close();
  assert.equal(seen, "", "cleared before release");
});

test("Chat: a model id written by hand, not in the list, is shown as it is", async () => {
  writeFileSync(file, OWN.replace('"mine": 1,', '"mine": 1,\n  "chat": { "defaultModel": "my-own-model" },'));
  H.props.section = "chat";
  const v = await open();
  draw(v);
  assert.ok(state.texts.includes("my-own-model"));
  await click(v, "pb-chat-model");
  assert.ok(state.ids.includes("pb-chat-model-my-own-model"));
});

test("opened by Search everywhere at a row: the body scrolls to it once, the row is on sel for FIND_HIGHLIGHT_MS, then plain", async () => {
  const { FIND_HIGHLIGHT_MS, tok } = await import("../roles/shared.js");
  const sel = tok(true, "compact").color.sel;
  H.props = { ...H.props, section: "general", row: "settings.general.density" };
  const afters = [];
  const v = new Patchbay();
  const cx = { ...mkcx(), timer: { every() {}, after: (ms, f) => afters.push([ms, f]) }, spawn: (f) => { const p = f(cx); tasks.push(p); return p; } };
  v.init({}, cx);
  await settle();
  const scrolled = [];
  v.st.scroll = { scroll_to_item: (i) => scrolled.push(i) };
  const sels = () => { draw(v); return state.calls.filter((c) => c[0] === "bg" && c[1] === sel).length; };
  const lit = sels();
  assert.equal(scrolled.length, 1, "scrolled once");
  sels();
  assert.equal(scrolled.length, 1, "not again on the next frame");
  const due = afters.filter(([ms]) => ms === FIND_HIGHLIGHT_MS);
  assert.equal(due.length, 1);
  due[0][1]({ notify() {} });
  assert.equal(sels(), lit - 1, "the highlight is gone");
  assert.equal(v.st.current, "general");
});

test("a Settings request with a row passes it to the window; without one the props have none", () => {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { settingsId: null, config: null, settingsReqAt: 0 });
  H.shared["patchbay.settings.request"] = { at: Date.now(), section: "general", row: "settings.general.density" };
  k.settingsRequestTick();
  assert.equal(H.opened[0].props.row, "settings.general.density");
  H.shared["patchbay.settings.request"] = { at: Date.now() + 1, section: "general" };
  k.settingsRequestTick();
  assert.equal("row" in H.opened.at(-1).props, false);
});

test("Settings loads installed agents and Codex models once when opened, skipping Codex when not installed", async () => {
  const CACHE = JSON.stringify({ models: [{ slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", supported_reasoning_levels: [{ effort: "low" }] }] });
  H.programs = [
    { key: "claude", name: "Claude Code", installed: true, run: ["claude"] },
    { key: "codex", name: "Codex", installed: true, run: ["codex"] },
    { key: "pi", name: "Pi", installed: false, run: ["pi"] },
  ];
  const codexAsked = (cmd, args) => cmd === "sh" && String(args[1]).includes("models_cache.json");
  H.exec = async (cmd, args) => (codexAsked(cmd, args) ? { code: 0, stdout: `model\tgpt-6.2-sol\ncatalog\t${CACHE}\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
  H.props.section = "coordinator";
  const v = await open();
  assert.deepEqual(v.st.agents, [{ key: "claude", name: "Claude Code" }, { key: "codex", name: "Codex" }]);
  assert.equal(v.st.codex?.model, "gpt-6.2-sol");
  assert.equal(v.st.codex?.models[0].id, "gpt-6.2-sol");
  const ctx = v.stCtx({ id: "coordinator" }, null);
  assert.deepEqual(ctx.agents, v.st.agents);
  assert.equal(ctx.codex, v.st.codex);
  H.programs = [{ key: "claude", name: "Claude Code", installed: true, run: ["claude"] }];
  H.execs.length = 0;
  const w = await open();
  assert.deepEqual(w.st.agents, [{ key: "claude", name: "Claude Code" }]);
  assert.equal(w.st.codex, null);
  assert.equal(H.execs.some(([cmd, args]) => codexAsked(cmd, args)), false);
});
