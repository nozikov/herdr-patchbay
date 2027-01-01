import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, existsSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { editConfig } from "../lib/json-edit.js";
import { parseStore } from "../lib/store.js";
import { emptySnapshot, serializeTasks, parseTasks } from "../lib/tasks-store.js";
import { parseIdeas, serializeIdeas } from "../lib/ideas.js";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-io-files-"));
after(() => rmSync(dir, { recursive: true }));
beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  rmSync(join(dir, "settings.json"), { force: true });
  rmSync(join(dir, "settings.error"), { force: true });
  resetHost({ appHome: dir, home: join(dir, "home") });
  mkdirSync(io.dataDir(), { recursive: true });
});
const put = (name, text) => writeFileSync(join(io.dataDir(), name), text);
const get = (name) => readFileSync(join(io.dataDir(), name), "utf8");
const has = (name) => existsSync(join(io.dataDir(), name));
const realMove = async (command, args) => {
  if (command !== "mv") return { code: 1, stdout: "", stderr: "" };
  renameSync(args.at(-2), args.at(-1));
  return { code: 0, stdout: "", stderr: "" };
};
const setA = (n) => (raw) => editConfig(raw, ["a"], n);

test("saveConfig, first in this file as the .bak flag lives for the whole process: the run's first change keeps the text before it in config.json.bak; later ones leave it", async () => {
  put("config.json", '{"a": 1}\n');
  const first = await io.saveConfig(setA(2));
  assert.deepEqual([first.ok, first.changed], [true, true]);
  assert.equal(get("config.json"), '{"a": 2}\n');
  assert.equal(get("config.json.bak"), '{"a": 1}\n');
  const at1 = H.shared[io.CONFIG_SIGNAL].at;
  await io.saveConfig(setA(3));
  assert.equal(get("config.json"), '{"a": 3}\n');
  assert.equal(get("config.json.bak"), '{"a": 1}\n', "the copy of the first text stays");
  assert.ok(H.shared[io.CONFIG_SIGNAL].at > at1, "the signal's at grows");
});

test("saveConfig: an edit that changes nothing writes nothing and signals nothing", async () => {
  put("config.json", '{"a": 1}\n');
  const mtime = statSync(join(io.dataDir(), "config.json")).mtimeMs;
  H.shared[io.CONFIG_SIGNAL] = { at: 5 };
  const r = await io.saveConfig(setA(1));
  assert.equal(r.changed, false);
  assert.equal(statSync(join(io.dataDir(), "config.json")).mtimeMs, mtime);
  assert.deepEqual(H.shared[io.CONFIG_SIGNAL], { at: 5 });
  assert.equal(get("config.json"), '{"a": 1}\n');
});

test("saveConfig: a missing file and an edit that adds nothing: no file", async () => {
  const r = await io.saveConfig((raw) => raw);
  assert.equal(r.ok, true);
  assert.equal(r.changed, false);
  assert.equal(existsSync(io.configFile()), false);
  assert.equal(H.shared[io.CONFIG_SIGNAL], undefined);
});

test("saveStore: .bak gets the previous text, sessions.json the store as JSON (2 spaces, one newline)", async () => {
  const one = { version: 1, records: { a: { position: "tab" } }, ui: { collapsedWorlds: [], collapsedProjects: [] } };
  await io.saveStore(one);
  assert.equal(get("sessions.json"), `${JSON.stringify(one, null, 2)}\n`);
  assert.equal(has("sessions.json.bak"), false, "no file before, no copy");
  const two = { ...one, records: {} };
  await io.saveStore(two);
  assert.equal(get("sessions.json.bak"), `${JSON.stringify(one, null, 2)}\n`);
  assert.equal(get("sessions.json"), `${JSON.stringify(two, null, 2)}\n`);
});

test("readStore: a broken sessions.json falls back to the .bak", async () => {
  const bak = JSON.stringify({ version: 1, records: { k: { position: "background" } }, ui: {} });
  put("sessions.json", "{ broken");
  put("sessions.json.bak", bak);
  const store = await io.readStore();
  assert.deepEqual(store, parseStore(null, bak));
  assert.equal(store.records.k.position, "background");
  assert.equal(get("sessions.json"), "{ broken", "reading writes nothing");
});

test("loadStore: a broken sessions.json falls back to the .bak and is never written over, so a good file is never replaced", async () => {
  const bak = JSON.stringify({ version: 1, records: { k: { position: "background" } }, ui: {} });
  put("sessions.json", "{ broken");
  put("sessions.json.bak", bak);
  assert.deepEqual(await io.loadStore(), parseStore(null, bak));
  assert.equal(get("sessions.json"), "{ broken");
  assert.equal(get("sessions.json.bak"), bak);
});

test("readStore is for the keys copy and never makes a file", async () => {
  rmSync(io.dataDir(), { recursive: true, force: true });
  assert.deepEqual(await io.readStore(), parseStore(null, null));
  assert.equal(existsSync(io.dataDir()), false);
});

test("saveIdeas: a file that is not JSON is never replaced; the same doc writes nothing", async () => {
  put("ideas.json", "not json at all");
  const bad = await io.saveIdeas((doc) => ({ ...doc, ideas: [{ id: "i", title: "T" }] }));
  assert.equal(bad.ok, false);
  assert.equal(get("ideas.json"), "not json at all");
  const text = serializeIdeas(parseIdeas(JSON.stringify({ ideas: [{ id: "i1", title: "One", at: 3 }] })));
  put("ideas.json", text);
  const same = await io.saveIdeas((doc) => doc);
  assert.deepEqual([same.ok, same.changed], [true, false]);
  assert.equal(get("ideas.json"), text);
  const more = await io.saveIdeas((doc) => ({ ...doc, ideas: [...doc.ideas, { id: "i2", title: "Two", body: "", projectId: null, session: null, at: 4 }] }));
  assert.equal(more.changed, true);
  assert.equal(JSON.parse(get("ideas.json")).ideas.length, 2);
});

test("writeTasks / readTasks: tasks.json is serializeTasks' text and keeps no .bak, being a cache; missing is an empty snapshot", async () => {
  const snap = { ...emptySnapshot(), at: 42, issues: [{ source: "jira", key: "AB-1", title: "T" }] };
  await io.writeTasks(snap);
  assert.equal(get("tasks.json"), serializeTasks(snap));
  assert.equal(has("tasks.json.bak"), false);
  assert.deepEqual(await io.readTasks(), parseTasks(serializeTasks(snap)));
  rmSync(join(io.dataDir(), "tasks.json"));
  assert.deepEqual(await io.readTasks(), emptySnapshot());
});

test("takeSettingsTest and takeNarrowFake: read once and removed; junk gives null", async () => {
  const cases = [
    ["narrow-fake.json", io.takeNarrowFake, '{"width": 120}', { width: 120 }],
    ["narrow-fake.json", io.takeNarrowFake, '{"clear": true}', { clear: true }],
    ["narrow-fake.json", io.takeNarrowFake, "x", null],
    ["narrow-fake.json", io.takeNarrowFake, "null", null],
    ["narrow-fake.json", io.takeNarrowFake, '{"width": "7"}', null],
    ["settings-test.json", io.takeSettingsTest, '{"path": ["a", 0], "value": 3}', { path: ["a", 0], value: 3 }],
    ["settings-test.json", io.takeSettingsTest, '{"path": ["a"]}', { path: ["a"], value: undefined }],
    ["settings-test.json", io.takeSettingsTest, "x", null],
    ["settings-test.json", io.takeSettingsTest, "null", null],
    ["settings-test.json", io.takeSettingsTest, '{"path": []}', null],
    ["settings-test.json", io.takeSettingsTest, '{"path": [-1]}', null],
    ["settings-test.json", io.takeSettingsTest, '{"path": [1.5]}', null],
    ["settings-test.json", io.takeSettingsTest, '{"path": "a"}', null],
  ];
  for (const [file, take, text, want] of cases) {
    put(file, text);
    assert.deepEqual(await take(), want, `${file} ${text}`);
    assert.equal(has(file), false, `${file} is removed`);
    assert.equal(await take(), null, "nothing left to take");
  }
});

test("saveHerdrSettings: Herdr's settings.error (why it refused the file) turns the save into an error; sleep waits 400 ms for Herdr to load the file first", async () => {
  const path = io.herdrSettingsFile();
  writeFileSync(path, '{"appearance": "dark"}\n');
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  const ok = await io.saveHerdrSettings((raw) => raw.replace("dark", "light"), { sleep });
  assert.deepEqual([ok.ok, ok.changed, ok.error], [true, true, null]);
  assert.deepEqual(waits, [400]);
  assert.equal(readFileSync(path, "utf8"), '{"appearance": "light"}\n');
  writeFileSync(join(dir, "settings.error"), "  bad value\n");
  const refused = await io.saveHerdrSettings((raw) => raw.replace("light", "dark"), { sleep });
  assert.deepEqual([refused.ok, refused.changed, refused.error], [false, true, "bad value"]);
  assert.deepEqual(waits, [400, 400]);
  const none = await io.saveHerdrSettings((raw) => raw, { sleep });
  assert.deepEqual([none.ok, none.changed, none.error], [true, false, null], "nothing written: settings.error is not looked at");
  assert.equal(waits.length, 2);
  const missing = await io.saveHerdrSettings(() => { throw new Error("nope"); });
  assert.deepEqual([missing.ok, missing.error], [false, "nope"]);
});

test("writeIdeaRequest: written as .tmp and renamed, so the inbox, read as *.json only, never sees half a file; no .tmp left", async () => {
  H.exec = (cmd, args) => {
    if (cmd === "mv" && H.mvFails !== true) renameSync(args[0], args[1]);
    if (cmd === "rm") rmSync(args[1], { force: true });
    return { code: cmd === "mv" && H.mvFails === true ? 1 : 0, stdout: "", stderr: "" };
  };
  const name = await io.writeIdeaRequest({ title: "T", body: "B" });
  assert.match(name, /^\d+-popup-[0-9a-f]{8}$/);
  assert.deepEqual(readdirSync(io.inboxDir()), [`${name}.json`]);
  assert.deepEqual(JSON.parse(readFileSync(`${io.inboxDir()}/${name}.json`, "utf8")), { title: "T", body: "B" });
  assert.deepEqual(H.execs.map(([c]) => c), ["chmod", "mv"]);
  assert.deepEqual(H.execs[1][1], [`${io.inboxDir()}/${name}.json.tmp`, `${io.inboxDir()}/${name}.json`]);
  H.mvFails = true;
  H.execs.length = 0;
  const log = console.log, said = [];
  console.log = (...a) => said.push(a.join(" "));
  const failed = await io.writeIdeaRequest({ title: "U" }).finally(() => { console.log = log; });
  assert.match(said.join(), /request not written: mv failed \(1\)/);
  assert.equal(failed, null);
  assert.deepEqual(H.execs.map(([c]) => c), ["chmod", "mv", "rm"], "rm goes through exec");
  assert.deepEqual(readdirSync(io.inboxDir()), [`${name}.json`], "no .tmp left");
  H.mvFails = false;
});

test("saveHerdrSettings keeps no backup: the mod writes nothing outside data/patchbay", async () => {
  writeFileSync(io.herdrSettingsFile(), '{"appearance": "dark"}\n');
  const r = await io.saveHerdrSettings((raw) => raw.replace("dark", "light"));
  assert.equal(r.changed, true);
  assert.deepEqual(readdirSync(dir).filter((f) => f.startsWith("settings")).sort(), ["settings.json"]);
});

test("pickSound asks the system picker for one file with a short button label, and a cancel is no file, not a failure", async () => {
  H.pickFiles = () => ["/s/a.mp3"];
  assert.deepEqual(await io.pickSound("Choose"), { paths: ["/s/a.mp3"] });
  assert.deepEqual(H.pickedFiles.at(-1), { prompt: "Choose", multiple: false });
  H.pickFiles = () => null;
  assert.deepEqual(await io.pickSound("Choose"), { paths: [] });
  H.pickFiles = () => { throw new Error("no picker"); };
  assert.equal(await io.pickSound("Choose"), null);
  H.pickFiles = null;
});

test("makeInbox makes the inbox private, as the CLI does, so it can be watched before the first idea", async () => {
  H.exec = (cmd, [mode, ...paths]) => {
    if (cmd === "chmod") for (const path of paths) chmodSync(path, parseInt(mode, 8));
    return { code: 0, stdout: "", stderr: "" };
  };
  await io.makeInbox();
  assert.equal(statSync(io.inboxDir()).mode & 0o777, 0o700);
});

test("removeInbox removes only a file inside the inbox", async () => {
  H.exec = () => ({ code: 0, stdout: "", stderr: "" });
  assert.equal(await io.removeInbox(`${io.inboxDir()}/1-a.json`), true);
  for (const bad of [`${io.dataDir()}/config.json`, `${io.inboxDir()}/../config.json`, `${io.inboxDir()}-other/x.json`, null]) {
    assert.equal(await io.removeInbox(bad), false, String(bad));
  }
  assert.deepEqual(H.execs, [["rm", ["-f", `${io.inboxDir()}/1-a.json`]]]);
});

test("every writer makes the data folder first", async () => {
  const fresh = () => rmSync(io.dataDir(), { recursive: true, force: true });
  fresh();
  assert.equal((await io.saveConfig(setA(1))).changed, true);
  assert.equal(get("config.json"), '{\n  "a": 1\n}\n', "a missing file is edited from {}");
  fresh();
  await io.saveIdeas((doc) => ({ ...doc, ideas: [{ id: "i", title: "T", body: "", projectId: null, session: null, at: 1 }] }));
  assert.equal(has("ideas.json"), true);
  fresh();
  await io.saveStore(parseStore(null));
  assert.equal(has("sessions.json"), true);
  fresh();
  await io.writeTasks(emptySnapshot());
  assert.equal(has("tasks.json"), true);
  fresh();
  H.exec = realMove;
  await io.writePerf("{}");
  assert.equal(get("perf.json"), "{}");
});

test("saveEpics round-trips trackers.epics through config.json and keeps other keys", async () => {
  put("config.json", '{"language": "ru"}\n');
  const r = await io.saveEpics(["jira:AB-1", "github:o/r#2"]);
  assert.deepEqual([r.ok, r.changed], [true, true]);
  assert.deepEqual(JSON.parse(get("config.json")), { language: "ru", trackers: { epics: ["jira:AB-1", "github:o/r#2"] } });
  assert.deepEqual(io.configOf(get("config.json")).trackers.epics, ["jira:AB-1", "github:o/r#2"]);
});

test("readStore reads the .bak only when sessions.json cannot be used", async () => {
  const good = JSON.stringify({ version: 1, records: { a: { position: "tab" } }, ui: {} });
  put("sessions.json", good);
  mkdirSync(join(io.dataDir(), "sessions.json.bak"));
  assert.deepEqual(await io.readStore(), parseStore(good, null), "a .bak that cannot be read is never asked for");
});

test("saveStore copies sessions.json to the .bak from the disk, at most once in five minutes, and never a file it cannot read as a store", async () => {
  const FIVE_MINUTES = 300000, at = Date.now() + 10 * FIVE_MINUTES;
  const text = (n) => JSON.stringify({ version: 1, records: { [`r${n}`]: { position: "tab" } }, ui: {} });
  const store = (n) => JSON.parse(text(n));
  put("sessions.json", text(1));
  await io.saveStore(store(2), at);
  assert.equal(get("sessions.json.bak"), text(1), "what was on the disk, not what was last written from memory");
  await io.saveStore(store(3), at + FIVE_MINUTES - 1);
  assert.equal(get("sessions.json.bak"), text(1), "too soon");
  put("sessions.json", text(4));
  await io.saveStore(store(5), at + FIVE_MINUTES);
  assert.equal(get("sessions.json.bak"), text(4));
  put("sessions.json", "{ broken");
  await io.saveStore(store(6), at + 2 * FIVE_MINUTES);
  assert.equal(get("sessions.json.bak"), text(4), "a broken file never replaces a good copy");
  assert.deepEqual(JSON.parse(get("sessions.json")), store(6));
});
