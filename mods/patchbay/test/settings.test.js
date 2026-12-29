import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { soundsOf, resetSection, editHerdrSettings, writeWithRetry, configDue, configStart, fromEmpty, signalAt, SECTION_IDS, sectionOr, configFileOpen, undoReset, UNDO_STALE } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { parseConfig, DEFAULT_CONFIG } from "../lib/config.js";

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const MADE_UP_OWNER_SHAPED = fixture("owner-config.json");
const HERDR_AS_SHIPPED = fixture("herdr-settings.json");

function changedLines(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  assert.equal(x.length, y.length, "line count");
  return y.map((l, i) => (l === x[i] ? null : [i, x[i], l])).filter(Boolean);
}

test("an edit without a change gives the same bytes", () => {
  const cfg = JSON.parse(MADE_UP_OWNER_SHAPED);
  assert.equal(editConfig(MADE_UP_OWNER_SHAPED, ["language"], "en"), MADE_UP_OWNER_SHAPED);
  assert.equal(editConfig(MADE_UP_OWNER_SHAPED, ["worlds"], cfg.worlds), MADE_UP_OWNER_SHAPED);
  assert.equal(editConfig(MADE_UP_OWNER_SHAPED, ["sidebar"], { expandOnlyCurrent: true, hidePreviews: false }), MADE_UP_OWNER_SHAPED);
  assert.equal(editConfig(MADE_UP_OWNER_SHAPED, ["nope"], undefined), MADE_UP_OWNER_SHAPED);
  assert.equal(editConfig(MADE_UP_OWNER_SHAPED, ["worlds", 0, "projects", 0, "repos", 0], "~/Work/Northwind/ledger-web"), MADE_UP_OWNER_SHAPED);
});

test("language: one line changes, the rest of the file stays", () => {
  const out = editConfig(MADE_UP_OWNER_SHAPED, ["language"], "ru");
  assert.deepEqual(changedLines(MADE_UP_OWNER_SHAPED, out), [[2, '  "language": "en",', '  "language": "ru",']]);
  assert.equal(JSON.parse(out).language, "ru");
});

test("~/ paths and an unknown key stay as they are", () => {
  const raw = MADE_UP_OWNER_SHAPED.replace('"version": 1,', '"version": 1,\n  "myOwnKey": { "keep": [1, 2] },');
  const out = editConfig(raw, ["worlds", 1, "name"], "Атлас");
  assert.match(out, /"myOwnKey": \{ "keep": \[1, 2\] \},/);
  assert.match(out, /"folder": "~\/Work\/Atlas"/);
  assert.equal((out.match(/"~\//g) ?? []).length, (raw.match(/"~\//g) ?? []).length);
  assert.equal(changedLines(raw, out).length, 1);
});

test("a new key goes at the end of its object with the file's indent; removing it gives the file back", () => {
  const out = editConfig(MADE_UP_OWNER_SHAPED, ["density"], "compact");
  assert.ok(out.endsWith('  ],\n  "density": "compact"\n}\n'), out.slice(-60));
  assert.equal(JSON.parse(out).density, "compact");
  assert.equal(editConfig(out, ["density"], undefined), MADE_UP_OWNER_SHAPED);
  const nested = editConfig(MADE_UP_OWNER_SHAPED, ["sidebar", "startTab"], "status");
  assert.match(nested, /"hidePreviews": false,\n {4}"startTab": "status"\n {2}\},/);
  assert.equal(editConfig(nested, ["sidebar", "startTab"], undefined), MADE_UP_OWNER_SHAPED);
});

test("a missing object is made whole; objects and arrays get the file's indent unit, taken from its first indented line (tabs too)", () => {
  const out = editConfig(MADE_UP_OWNER_SHAPED, ["chat", "defaultView"], "chat");
  assert.ok(out.endsWith('  ],\n  "chat": {\n    "defaultView": "chat"\n  }\n}\n'), out.slice(-80));
  const arr = editConfig(MADE_UP_OWNER_SHAPED, ["worlds", 3, "projects", 2, "repos"], ["~/a", "~/b"]);
  assert.match(arr, /"repos": \[\n {12}"~\/a",\n {12}"~\/b"\n {10}\],/);
  const tabs = editConfig('{\n\t"a": {\n\t\t"b": 1\n\t}\n}', ["a", "c"], { d: true });
  assert.equal(tabs, '{\n\t"a": {\n\t\t"b": 1,\n\t\t"c": {\n\t\t\t"d": true\n\t\t}\n\t}\n}');
});

test("empty objects (no indented line to copy: two spaces) and one-line objects (an element stays on the line), arrays by index", () => {
  assert.equal(editConfig("{}", ["a"], 1), '{\n  "a": 1\n}');
  assert.equal(editConfig('{"a": 1}', ["b"], [2]), '{"a": 1, "b": [2]}');
  assert.equal(editConfig('{"a": [1, 2]}', ["a", 2], 3), '{"a": [1, 2, 3]}');
  assert.equal(editConfig('{"a": [1, 2]}', ["a", 0], undefined), '{"a": [2]}');
  assert.equal(editConfig('{"a": [1, 2]}', ["a", 1], undefined), '{"a": [1]}');
  assert.equal(editConfig('{"a": [1]}', ["a", 0], undefined), '{"a": []}');
  assert.throws(() => editConfig('{"a": [1, 2]}', ["a", 5], 3));
  assert.throws(() => editConfig('{"a": 1}', ["a", "b"], 3));
});

test("deleting a key takes its separator: the comma before it, or the one after it when it is first; first, middle, last, only", () => {
  const raw = '{\n  "a": 1,\n  "b": "x,}",\n  "c": [1]\n}\n';
  assert.equal(editConfig(raw, ["a"], undefined), '{\n  "b": "x,}",\n  "c": [1]\n}\n');
  assert.equal(editConfig(raw, ["b"], undefined), '{\n  "a": 1,\n  "c": [1]\n}\n');
  assert.equal(editConfig(raw, ["c"], undefined), '{\n  "a": 1,\n  "b": "x,}"\n}\n');
  assert.equal(editConfig('{\n  "a": 1\n}\n', ["a"], undefined), "{}\n");
  const owner = editConfig(MADE_UP_OWNER_SHAPED, ["theme"], undefined);
  assert.equal(JSON.parse(owner).theme, undefined);
  assert.equal(owner.split("\n").length, MADE_UP_OWNER_SHAPED.split("\n").length - 1);
});

test("strings with escapes (\\\" and \\\\ skipped whole, \\uXXXX's digits plain characters) and look-alike keys are not mistaken for structure", () => {
  const raw = '{"x": "say \\"language\\": {", "language": "en", "u": "\\u0041\\\\"}';
  const out = editConfig(raw, ["language"], "ru");
  assert.equal(out, '{"x": "say \\"language\\": {", "language": "ru", "u": "\\u0041\\\\"}');
  assert.deepEqual(JSON.parse(out), { x: 'say "language": {', language: "ru", u: "A\\" });
});

test("text that is not JSON is refused", () => {
  assert.throws(() => editConfig("{oops", ["language"], "ru"));
  assert.throws(() => editConfig('{"a": 1,}', ["a"], 2));
  assert.throws(() => editConfig("[1]", ["a"], 2));
});

test("CRLF files keep CRLF", () => {
  const out = editConfig('{\r\n  "a": 1\r\n}\r\n', ["b"], { c: 2 });
  assert.equal(out, '{\r\n  "a": 1,\r\n  "b": {\r\n    "c": 2\r\n  }\r\n}\r\n');
});

test("resetSection sidebar leaves worlds and the rest alone", () => {
  const raw = editConfig(editConfig(MADE_UP_OWNER_SHAPED, ["sidebar", "startTab"], "status"), ["language"], "ru");
  const out = resetSection(raw, "sidebar");
  const before = JSON.parse(raw), after = JSON.parse(out);
  assert.deepEqual(after.worlds, before.worlds);
  assert.equal(after.language, "ru");
  assert.deepEqual(after.sidebar, {});
  assert.deepEqual(parseConfig(out, "/Users/x").sidebar, DEFAULT_CONFIG.sidebar);
  assert.equal(out.slice(out.indexOf('"worlds"')), raw.slice(raw.indexOf('"worlds"')));
});

test("resetSection keeps the owner's own keys under sidebar and chat (the legacy queueRows and sections too: no schema keys any more), and the object itself", () => {
  const raw = '{\n  "sidebar": {\n    "mine": 1,\n    "startTab": "status",\n    "queueRows": 1,\n    "sections": []\n  },\n  "chat": {\n    "defaultView": "chat",\n    "x": [2]\n  }\n}\n';
  assert.equal(resetSection(raw, "sidebar"), '{\n  "sidebar": {\n    "mine": 1,\n    "queueRows": 1,\n    "sections": []\n  },\n  "chat": {\n    "defaultView": "chat",\n    "x": [2]\n  }\n}\n');
  assert.equal(resetSection(raw, "chat"), '{\n  "sidebar": {\n    "mine": 1,\n    "startTab": "status",\n    "queueRows": 1,\n    "sections": []\n  },\n  "chat": {\n    "x": [2]\n  }\n}\n');
  assert.equal(resetSection('{\n  "chat": {\n    "quickAsks": true\n  }\n}\n', "chat"), '{\n  "chat": {}\n}\n');
});

test("resetSection trackers drops the first-message texts and keeps the idea text, the addresses and the review repos", () => {
  const raw = JSON.stringify({ trackers: { jira: { url: "https://j.x" }, reviewRepos: ["gitlab:g/p"], freshDays: 3,
    messages: { start: "a", review: "b", estimate: "c", ideaIssue: "d" } } }, null, 2);
  const after = JSON.parse(resetSection(raw, "trackers")).trackers;
  assert.deepEqual(after.messages, { ideaIssue: "d" });
  assert.equal(after.jira.url, "https://j.x");
  assert.deepEqual(after.reviewRepos, ["gitlab:g/p"]);
  assert.equal("freshDays" in after, false);
});

test("probe cases: Cyrillic, surrogates, nested arrays, whitespace at the end, empty arrays, duplicate keys", () => {
  const ru = '{\n  "worlds": [\n    { "name": "Мир \\"один\\"", "hue": 305 }\n  ]\n}\n';
  assert.equal(editConfig(ru, ["worlds", 0, "name"], "Свой мир"), '{\n  "worlds": [\n    { "name": "Свой мир", "hue": 305 }\n  ]\n}\n');
  assert.equal(editConfig(ru, ["worlds", 0, "name"], 'Мир "один"'), ru);
  const emoji = '{"a": "\\ud83d\\ude00", "b": 1}';
  assert.equal(editConfig(emoji, ["a"], "\u{1F600}"), emoji);
  assert.equal(editConfig(emoji, ["b"], "\u{1F600}"), '{"a": "\\ud83d\\ude00", "b": "\u{1F600}"}');
  assert.equal(editConfig('{"a": [[1, 2], [3]]}', ["a", 1, 1], 4), '{"a": [[1, 2], [3, 4]]}');
  assert.equal(editConfig('{\n  "a": [\n    [1, 2]\n  ]\n}', ["a", 0], [5]), '{\n  "a": [\n    [\n      5\n    ]\n  ]\n}');
  assert.equal(editConfig('{\n  "a": 1\n}  \n\n', ["b"], 2), '{\n  "a": 1,\n  "b": 2\n}  \n\n');
  assert.equal(editConfig('{\n  "a": 1,\n  "b": 2   \n}\n', ["b"], undefined), '{\n  "a": 1   \n}\n');
  assert.equal(editConfig('{\n  "w": {\n    "r": []\n  }\n}\n', ["w", "r", 0], "~/x"), '{\n  "w": {\n    "r": [\n      "~/x"\n    ]\n  }\n}\n');
  assert.throws(() => editConfig('\ufeff{"a": 1}', ["a"], 2), "a BOM: refused, not guessed");
  assert.throws(() => editConfig('{"a": "\\q", "b": 1}', ["b"], 2));
});

test("fromEmpty: a missing file is edited from {}; adding nothing to it gives null (no write)", () => {
  const f = fromEmpty((raw) => editConfig(raw, ["a"], 1));
  assert.equal(f(null), '{\n  "a": 1\n}\n');
  assert.equal(f('{"b": 2}'), '{"b": 2, "a": 1}');
  assert.equal(fromEmpty((raw) => editConfig(raw, ["a"], undefined))(null), null);
  assert.equal(fromEmpty((raw) => resetSection(raw, "sidebar"))(null), null);
});

test("signalAt: now, or just above the last signal (a clock step back, two saves in one ms)", () => {
  assert.equal(signalAt(undefined, 1000), 1000);
  assert.equal(signalAt(500, 1000), 1000);
  assert.equal(signalAt(1000, 1000), 1001);
  assert.equal(signalAt(5000, 1000), 5001);
});

test("resetSection general and chat", () => {
  let raw = editConfig(MADE_UP_OWNER_SHAPED, ["language"], "ru");
  raw = editConfig(raw, ["density"], "compact");
  raw = editConfig(raw, ["chat", "defaultModel"], "opus");
  raw = editConfig(raw, ["defaultAgent"], "codex");
  const g = parseConfig(resetSection(raw, "general"), "/Users/x");
  assert.equal(g.language, "en"); assert.equal(g.density, "normal"); assert.equal(g.defaultAgent, "codex");
  assert.equal(g.chat.defaultModel, "opus");
  const c = parseConfig(resetSection(raw, "chat"), "/Users/x");
  assert.equal(c.defaultAgent, "claude"); assert.deepEqual(c.chat, DEFAULT_CONFIG.chat); assert.equal(c.language, "ru");
});

test("resetSection worlds keeps every world and project (the owner's data), only collapsed and a project's grouping go; notifications change nothing in config.json (the sounds are Herdr's) but still refuse a file that is not JSON; an unknown section changes nothing", () => {
  let raw = editConfig(MADE_UP_OWNER_SHAPED, ["worlds", 0, "collapsed"], true);
  raw = editConfig(raw, ["worlds", 1, "projects", 2, "grouping"], "never");
  const out = resetSection(raw, "worlds");
  assert.equal(out, MADE_UP_OWNER_SHAPED);
  assert.equal(resetSection(MADE_UP_OWNER_SHAPED, "notifications"), MADE_UP_OWNER_SHAPED);
  assert.throws(() => resetSection("{oops", "notifications"), /not JSON/);
  assert.equal(resetSection(MADE_UP_OWNER_SHAPED, "nope"), MADE_UP_OWNER_SHAPED, "an unknown section changes nothing");
});

test("editHerdrSettings: system removes appearance (Herdr then follows the system), other keys stay", () => {
  const sys = editHerdrSettings(HERDR_AS_SHIPPED, { appearance: "system" });
  assert.deepEqual(JSON.parse(sys), { zoom: 1, sounds: { enabled: true }, font_ligatures: false, minimum_contrast: 1 });
  assert.equal(sys, HERDR_AS_SHIPPED.replace(',\n  "appearance": "dark"', ""));
  const light = editHerdrSettings(HERDR_AS_SHIPPED, { appearance: "light" });
  assert.deepEqual(changedLines(HERDR_AS_SHIPPED, light), [[7, '  "appearance": "dark"', '  "appearance": "light"']]);
  assert.equal(editHerdrSettings(sys, { appearance: "dark" }), HERDR_AS_SHIPPED);
  assert.equal(editHerdrSettings(HERDR_AS_SHIPPED, { appearance: "dark" }), HERDR_AS_SHIPPED);
  assert.throws(() => editHerdrSettings(HERDR_AS_SHIPPED, { appearance: "pink" }));
});

test("editHerdrSettings: sounds keys one by one (enabled a boolean, done and blocked a file); null removes a file, so Herdr plays its bundled sound", () => {
  const out = editHerdrSettings(HERDR_AS_SHIPPED, { sounds: { enabled: false, done: "/Users/x/done.mp3" } });
  assert.deepEqual(JSON.parse(out).sounds, { enabled: false, done: "/Users/x/done.mp3" });
  assert.equal(JSON.parse(out).zoom, 1);
  const back = editHerdrSettings(out, { sounds: { enabled: true, done: null } });
  assert.equal(back, HERDR_AS_SHIPPED);
  assert.deepEqual(JSON.parse(editHerdrSettings("{}", { sounds: { blocked: "b.mp3" } })), { sounds: { blocked: "b.mp3" } });
  assert.equal(editHerdrSettings(HERDR_AS_SHIPPED, {}), HERDR_AS_SHIPPED);
  for (const sounds of [{ enabled: "yes" }, { done: "" }, { blocked: 5 }, { volume: 3 }, null]) {
    assert.throws(() => editHerdrSettings(HERDR_AS_SHIPPED, { sounds }), /sounds/, JSON.stringify(sounds));
  }
});

test("writeWithRetry: write gets the text read as expected (Herdr's writeTextFile refuses a stale one), so another writer between read and write is not lost", async () => {
  let file = '{\n  "language": "en"\n}\n';
  let raced = false;
  const read = async () => file;
  const write = async (text, expected) => {
    if (!raced) { raced = true; file = '{\n  "language": "en",\n  "theme": "light"\n}\n'; }
    if (expected !== file) throw new Error("stale");
    file = text;
  };
  const r = await writeWithRetry({ read, write, edit: (raw) => editConfig(raw, ["language"], "ru") });
  assert.equal(r.ok, true); assert.equal(r.tries, 2);
  assert.deepEqual(JSON.parse(file), { language: "ru", theme: "light" });
});

test("writeWithRetry: gives up after 3 tries; no change or bad JSON writes nothing", async () => {
  let writes = 0;
  const r = await writeWithRetry({ read: async () => "{}", write: async () => { writes++; throw new Error("stale"); },
    edit: (raw) => editConfig(raw, ["a"], 1) });
  assert.equal(r.ok, false); assert.equal(writes, 3);
  writes = 0;
  const same = await writeWithRetry({ read: async () => "{}", write: async () => { writes++; }, edit: (raw) => raw });
  assert.equal(same.ok, true); assert.equal(same.changed, false); assert.equal(writes, 0);
  const bad = await writeWithRetry({ read: async () => "{oops", write: async () => { writes++; },
    edit: (raw) => editConfig(raw, ["a"], 1) });
  assert.equal(bad.ok, false); assert.equal(writes, 0);
  let before = 0;
  const missing = await writeWithRetry({ read: async () => null, write: async (t, e) => { writes++; assert.equal(e, null); },
    edit: (raw) => editConfig(raw ?? "{}", ["a"], 1), before: async () => { before++; } });
  assert.equal(missing.ok, true); assert.equal(writes, 1); assert.equal(before, 1);
  writes = 0;
  const nothing = await writeWithRetry({ read: async () => null, write: async () => { writes++; }, edit: () => null });
  assert.equal(nothing.ok, true); assert.equal(nothing.changed, false); assert.equal(writes, 0);
});

test("new config fields have defaults and only allowed values", () => {
  const d = parseConfig(MADE_UP_OWNER_SHAPED, "/Users/x");
  assert.equal(d.density, "normal"); assert.equal(d.startup, "nothing");
  assert.deepEqual(d.sidebar, { expandOnlyCurrent: true, hidePreviews: false,
    startTab: "last", queueOrder: "oldest", grouping: "auto", highlightUntilOpened: true });
  assert.deepEqual(d.chat, { defaultView: "terminal", defaultModel: "", defaultEffort: "", quickAsks: false, linkBrowsers: ["safari", "dia", "chrome"] });
  assert.equal(d.defaultAgent, "claude");
  const v = parseConfig(JSON.stringify({ density: "compact", startup: "waiting", chat: { defaultView: "chat",
    defaultModel: "opus", defaultEffort: "high", quickAsks: true, linkBrowsers: ["yandex", "netscape", "safari", 7] },
    sidebar: { startTab: "status", queueOrder: "newest", grouping: "never", highlightUntilOpened: false } }), "/Users/x");
  assert.equal(v.density, "compact"); assert.equal(v.startup, "waiting");
  assert.deepEqual(v.chat, { defaultView: "chat", defaultModel: "opus", defaultEffort: "high", quickAsks: true, linkBrowsers: ["safari", "yandex"] });
  assert.equal(v.sidebar.startTab, "status"); assert.equal(v.sidebar.queueOrder, "newest");
  assert.equal(v.sidebar.grouping, "never"); assert.equal(v.sidebar.highlightUntilOpened, false);
  for (const tab of ["last", "worlds", "status"]) {
    assert.equal(parseConfig(JSON.stringify({ sidebar: { startTab: tab } }), "/Users/x").sidebar.startTab, tab);
  }
  const bad = parseConfig(JSON.stringify({ density: "tiny", sidebar: { startTab: "queue" } }), "/Users/x");
  assert.equal(bad.density, "normal"); assert.equal(bad.sidebar.startTab, "last");
});

test("configDue: a signal is acted on once; after a restart the copy starts from the kept signal (configStart), as it reads its config fresh anyway", () => {
  const started = configDue({ at: 100 }, 0);
  assert.deepEqual(started, { reload: true, at: 100 });
  assert.deepEqual(configDue({ at: 100 }, 100), { reload: false, at: 100 });
  assert.deepEqual(configDue({ at: 250 }, 100), { reload: true, at: 250 });
  assert.deepEqual(configDue({ at: 90 }, 100), { reload: false, at: 100 });
  assert.deepEqual(configDue(null, 100), { reload: false, at: 100 });
  assert.deepEqual(configDue({ at: "x" }, 100), { reload: false, at: 100 });
  const seen = configStart({ at: 100 });
  assert.equal(seen, 100);
  assert.equal(configDue({ at: 100 }, seen).reload, false);
  assert.equal(configStart(undefined), 0);
});


test("the window's sections in the left list's order (spec 3.11); an unknown or missing section opens General", () => {
  assert.deepEqual(SECTION_IDS, ["general", "sidebar", "worlds", "trackers", "secrets", "notifications", "chat", "coordinator", "starts", "shortcuts"]);
  assert.equal(sectionOr("chat"), "chat");
  for (const x of [undefined, null, "", "status-bar", "constructor", 3]) assert.equal(sectionOr(x), "general");
});

test("Open config file: the panel shows Files and patchbay-files is asked for the path; no panel, nothing", () => {
  const tree = { id: "root", children: [{ id: "main" }, { id: "panel", hidden: true, children: [
    { id: "panel-body", type: "stack", active: "changes", children: [{ id: "files" }, { id: "changes" }] }] }] };
  assert.deepEqual(configFileOpen(tree, "/h/data/patchbay/config.json", 1000), {
    runs: [["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }]],
    post: { path: "/h/data/patchbay/config.json", at: 1000 },
  });
  assert.equal(configFileOpen({ id: "root", children: [{ id: "main" }] }, "/x", 1), null);
  assert.equal(configFileOpen(null, "/x", 1), null);
});


test("Undo of a reset: the text before it comes back only while the file is still what the reset wrote", () => {
  const before = '{\n  "language": "ru"\n}\n', after = "{\n}\n";
  const edit = undoReset(before, after);
  assert.equal(edit(after), before);
  assert.throws(() => edit('{\n  "density": "compact"\n}\n'), new RegExp(UNDO_STALE));
  assert.throws(() => edit(null), new RegExp(UNDO_STALE));
});

test("Herdr's sounds from its settings.json: on unless it says off; a file per sound, else null (the bundled one)", () => {
  assert.deepEqual(soundsOf('{"sounds":{"enabled":false,"done":"/s/d.mp3","x":1}}'), { enabled: false, done: "/s/d.mp3", blocked: null });
  assert.deepEqual(soundsOf('{"sounds":{"blocked":"b.mp3","done":""}}'), { enabled: true, done: null, blocked: "b.mp3" });
  assert.deepEqual(soundsOf('{"zoom":1}'), { enabled: true, done: null, blocked: null });
  assert.deepEqual(soundsOf(null), { enabled: true, done: null, blocked: null });
  assert.deepEqual(soundsOf("not json"), { enabled: true, done: null, blocked: null });
});

test("Notifications' reset: sounds on, no files of the owner's, every other key kept", () => {
  const raw = '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": false,\n    "done": "/a.mp3",\n    "blocked": "/b.mp3",\n    "volume": 3\n  }\n}\n';
  assert.equal(editHerdrSettings(raw, { sounds: { enabled: true, done: null, blocked: null } }),
    '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": true,\n    "volume": 3\n  }\n}\n');
});

test("a sound file picked: the first path, only an absolute MP3 (Herdr plays MP3s); cancelled: null; the picker failed: an error", async () => {
  const { soundPick } = await import("../lib/settings.js");
  assert.deepEqual(soundPick({ paths: ["/Users/me/Sounds/Ding.MP3", "/Users/me/b.mp3"] }), { path: "/Users/me/Sounds/Ding.MP3" });
  assert.deepEqual(soundPick({ paths: ["/Users/me/a.wav"] }), { error: "settings.notif.err.mp3" });
  assert.deepEqual(soundPick({ paths: ["relative.mp3"] }), { error: "settings.notif.err.mp3" }, "only an absolute path is stored");
  assert.equal(soundPick({ paths: [] }), null);
  assert.deepEqual(soundPick({}), { error: "settings.notif.err.pick" });
  assert.deepEqual(soundPick(null), { error: "settings.notif.err.pick" });
});

test("a duplicate key: a removal takes every member with it (JSON.parse would read the one left); a set edits the last one, the one JSON.parse reads", () => {
  assert.equal(editConfig('{"a": 1, "b": 0, "a": 2}', ["a"], undefined), '{"b": 0}');
  assert.equal(editConfig('{"a": 1, "a": 2, "a": 3}', ["a"], undefined), "{}");
  assert.equal(editConfig('{"a": 1, "a": 2}', ["a"], 3), '{"a": 1, "a": 3}');
  assert.equal(editConfig('{"a": 1, "a": 2}', ["a"], 2), '{"a": 1, "a": 2}');
});

test("an empty object or array gets its first element on a line of its own, one indent deeper than the line its bracket is on", () => {
  assert.equal(editConfig('{\n  "w": {\n    "x": {}\n  }\n}\n', ["w", "x", "k"], 1), '{\n  "w": {\n    "x": {\n      "k": 1\n    }\n  }\n}\n');
  assert.equal(editConfig('{\n  "w": {\n    "r": []\n  }\n}\n', ["w", "r", 0], 1), '{\n  "w": {\n    "r": [\n      1\n    ]\n  }\n}\n');
  assert.equal(editConfig('{"a": {}}', ["a", "b"], 1), '{"a": {\n  "b": 1\n}}');
  assert.throws(() => editConfig("{}", ["a", 1], 1), /cannot make index 1/);
});

test("resetSection removes every sidebar and chat key the schema has a default for, so parseConfig's defaults apply", () => {
  const off = (v) => (typeof v === "boolean" ? !v : `x-${v}`);
  const set = (raw, section) => Object.entries(DEFAULT_CONFIG[section]).reduce((t, [k, v]) => editConfig(t, [section, k], off(v)), raw);
  for (const section of ["sidebar", "chat"]) {
    const raw = set("{}\n", section);
    assert.equal(Object.keys(JSON.parse(raw)[section]).length, Object.keys(DEFAULT_CONFIG[section]).length);
    assert.deepEqual(JSON.parse(resetSection(raw, section))[section], {}, section);
  }
});

test("writeWithRetry: before (the config's .bak) gets the text read, before every write; the result is { ok, changed, text, tries }, or { ok: false, error, tries } with the last write's error", async () => {
  const seen = [];
  let n = 0;
  const failed = await writeWithRetry({ read: async () => `{"n": ${++n}}`, write: async () => { throw new Error(`stale ${n}`); },
    edit: (raw) => editConfig(raw, ["a"], 1), before: async (current) => { seen.push(current); } });
  assert.deepEqual(failed, { ok: false, error: "stale 3", tries: 3 });
  assert.deepEqual(seen, ['{"n": 1}', '{"n": 2}', '{"n": 3}']);
  const changed = await writeWithRetry({ read: async () => "{}", write: async () => {}, edit: (raw) => editConfig(raw, ["a"], 1) });
  assert.deepEqual(changed, { ok: true, changed: true, text: '{\n  "a": 1\n}', tries: 1 });
  const same = await writeWithRetry({ read: async () => "{}", write: async () => {}, edit: (raw) => raw });
  assert.deepEqual(same, { ok: true, changed: false, text: "{}", tries: 1 });
  const bad = await writeWithRetry({ read: async () => "{oops", write: async () => {}, edit: (raw) => editConfig(raw, ["a"], 1) });
  assert.equal(bad.ok, false); assert.equal(bad.tries, 1); assert.match(bad.error, /not JSON/);
});

test("resetSection notifications drops the pop-up settings and leaves the rest of the config alone", () => {
  const raw = JSON.stringify({ language: "ru", notices: { keep: 0, merge: false } });
  assert.deepEqual(JSON.parse(resetSection(raw, "notifications")), { language: "ru", notices: {} });
});
