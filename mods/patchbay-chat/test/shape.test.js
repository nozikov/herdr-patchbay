import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const { default: Chat, mixIn } = await import("../main.js");
const root = new URL("../", import.meta.url);

test("mixIn puts methods on the prototype as a class body would: non-enumerable, writable, configurable; a name twice throws", () => {
  class A { own() {} }
  mixIn(A, { x() { return 1; } }, { y() { return 2; } });
  const d = Object.getOwnPropertyDescriptor(A.prototype, "x");
  assert.equal(d.enumerable, false);
  assert.equal(d.writable, true);
  assert.equal(d.configurable, true);
  assert.equal(new A().y(), 2);
  assert.deepEqual(Object.keys(A.prototype), []);
  assert.throws(() => mixIn(A, { x() {} }), /mixIn: x twice/);
  assert.throws(() => mixIn(A, { own() {} }), /mixIn: own twice/);
  assert.throws(() => mixIn(A, { z() {} }, { z() {} }), /mixIn: z twice/);
});

const HOST_CONCERNS_TESTS_AND_SCENES_CALL = [
  "init", "initState", "render", "draw", "close",
  "header", "notice", "conversationPicker",
  "statusRow", "restartRow", "waiting", "footer",
  "rows", "foldOf", "toggleFold", "sender", "liveLines", "key", "guess",
  "edges", "barLayout", "hitBar", "clickRow", "copy", "act", "actWord", "actResult", "actTick", "barAlways",
  "row", "rangeRows", "placed", "placeRow", "initList", "watchBlank", "forgetHeights", "watchMeasured", "watchZoom",
  "enter", "sendBox", "addFiles", "pickFiles", "suggestions", "pick", "sizeBox", "takeKeys", "composerInit",
  "draftNow", "draftSigOf", "draftTick", "leaveDraft", "setBox", "enterDraft",
  "queueOf", "send", "sendTick", "sendReqTick", "sendFromFile", "say", "deliver", "sendGate", "sendNow", "retry",
  "unqueue", "setAside", "bringBackRow", "unsentTick", "steerNow", "openTerminal", "sendTo",
  "loadDefaults", "running", "pickWords", "openModels", "toggleModels", "restartSay", "restartWith", "restartFromFile",
  "keysAtStart", "isShown", "focusCommand", "target", "retargetNow", "slate", "sideAt", "sideSending", "closeSide",
  "gutter", "paneOf", "follow_to", "set", "nap", "readProps", "watchShown", "retarget", "mayBeStarting", "awaitsAgent", "agentIsYoung", "retargetSideSoon", "backFromTerminal", "boxIsInFront", "waitForAgent", "watchStatus",
  "status", "statusOf", "isLive", "busy", "subagents", "subSig", "subKey", "readHint", "readActivity",
  "locate", "chooseConversation", "changeConversation",
  "follow", "pull", "rebuild", "loadEarlier", "loadResults", "publishDebug",
];

test("Chat.prototype has every method the host, the other concerns, the tests and the scenes call through the instance", () => {
  for (const name of HOST_CONCERNS_TESTS_AND_SCENES_CALL) assert.equal(typeof Chat.prototype[name], "function", name);
});

const withoutCommentsAndStrings = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1").replace(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, '""');
const chatCodeFiles = () => ["main.js", ...["chat", "ui"].flatMap((dir) => readdirSync(new URL(`${dir}/`, root)).filter((f) => f.endsWith(".js")).map((f) => `${dir}/${f}`))];

const shared = new URL("chat/shared.js", root).href;

test("one restarting set: every file that mentions it in code imports it from chat/shared.js, none declares its own", () => {
  let mentions = 0;
  for (const file of chatCodeFiles()) {
    if (file === "chat/shared.js") continue;
    const src = readFileSync(new URL(file, root), "utf8");
    if (!/\brestarting\b/.test(withoutCommentsAndStrings(src))) continue;
    mentions++;
    const specs = [...src.matchAll(/import\s*\{[^}]*\brestarting\b[^}]*\}\s*from\s*"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(specs.length > 0, `${file} imports restarting`);
    for (const spec of specs) assert.equal(new URL(spec, new URL(file, root)).href, shared, `${file} imports restarting from chat/shared.js, not ${spec}`);
    assert.doesNotMatch(withoutCommentsAndStrings(src), /\b(?:const|let|var)\s+restarting\b/, `${file} declares its own restarting`);
  }
  assert.ok(mentions > 0);
  assert.match(readFileSync(new URL("chat/shared.js", root), "utf8"), /export const restarting = new HeldSet\(RESTART_HELD_MS\)/);
});
