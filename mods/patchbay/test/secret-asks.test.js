import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost, state, reset } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { t } from "../lib/i18n.js";

const { default: Patchbay } = await import("../main.js");
const { cleanAsk, askSession, askModel, waitingAsks, splitTokens, MAX_TOKEN_CHARS, COMMAND_CHARS } = await import("../lib/secret-asks.js");
const { listAsks, answerAsk, askDir, secretBin } = await import("../io/secrets.js");
const { SECRET_ASK_WIDTH, SECRET_ASK_CLOSED } = await import("../roles/shared.js");

const mkid = (n) => n.toString(16).padStart(32, "0");
const ID1 = "a1".repeat(16);
const ID2 = "b2".repeat(16);
const CONFIG = parseConfig(JSON.stringify({ language: "en", worlds: [{ id: "sh", name: "Ashdown", hue: 305,
  projects: [{ id: "patrons", name: "patrons-OPC", type: "code-work", folder: "/w/patrons" }] }] }), "/h");
const FILE = (id, over = {}) => ({ id, at: Date.now(), names: ["DB_PASSWORD", "JIRA_TOKEN"], command: "tools/export.sh --since 2026-11-01", file: "/w/patrons/tools/export.sh",
  changed: false, allowAlways: true, project: "patrons", machine: "mac", terminal: "term-7", ...over });

let dir;
let asks;
let listed;
let listing;
let answerCode;
const list = (id, over) => { listed.push(FILE(id, over)); return id; };
const unlist = (id) => { listed = listed.filter((a) => a.id !== id); };
const issuer = async (command, args) => {
  if (command !== secretBin()) return { code: 1, stdout: "", stderr: "" };
  if (args[0] === "asks") return listing === 0 ? { code: 0, stdout: JSON.stringify({ ok: true, test: true, asks: listed }), stderr: "" } : { code: listing, stdout: "", stderr: "" };
  return { code: answerCode, stdout: "", stderr: "" };
};
const answers = () => H.execs.filter(([c, a]) => c === secretBin() && a[0] === "answer");
const host = (over = {}) => resetHost({ appHome: dir, home: dir, exec: issuer, ...over });

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pb-secret-"));
  const data = join(dir, "data", "patchbay");
  asks = join(data, "secret-asks");
  mkdirSync(asks, { recursive: true });
  const programDir = join(data, "secrets", "bin", "Patchbay.app", "Contents", "MacOS");
  mkdirSync(programDir, { recursive: true });
  writeFileSync(join(programDir, "patchbay-secret"), "");
  listed = [];
  listing = 0;
  answerCode = 0;
  host();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function sidebar() {
  const v = new Patchbay();
  v.config = CONFIG;
  v.snapshot = () => [{ address: "w/t/term-7", id: "s1", tabName: "Loans", status: "working", program: { key: "claude", name: "Claude", icon: null } }];
  return v;
}

const quiet = async (work) => {
  const log = console.log;
  const lines = [];
  console.log = (line) => lines.push(line);
  try { await work(); } finally { console.log = log; }
  return lines;
};

test("an ask listed by the issuer becomes a model: variables, command, project name from the config, machine", async () => {
  list(ID1);
  const [ask] = await listAsks();
  assert.equal(ask.id, ID1);
  assert.deepEqual(H.execs.at(-1), [secretBin(), ["asks"]]);
  const m = askModel(ask, { session: { name: "Loans", state: "working", program: "claude" }, config: CONFIG }, (k) => t("en", k));
  assert.deepEqual(m.variables, ["DB_PASSWORD", "JIRA_TOKEN"]);
  assert.equal(m.command, "tools/export.sh --since 2026-11-01");
  assert.equal(m.where, "This Mac · patrons-OPC");
  assert.equal(m.machine, "mac");
  assert.equal(m.name, "Loans");
  assert.equal(m.allowAlways, true);
});

test("the list is one bounded exec of the program; anything that is not an ask in it is dropped, and a failed or huge answer is an error", async () => {
  const seen = [];
  H.exec = async (command, args, options) => { seen.push([command, args, options]); return issuer(command, args); };
  list(ID1);
  listed.push({ id: ID2, names: [] }, "junk", null);
  assert.deepEqual((await listAsks()).map((a) => a.id), [ID1]);
  assert.equal(seen[0][2].timeout, 5000);
  listing = 69;
  await assert.rejects(listAsks(), /69/);
  H.exec = async () => ({ code: 0, stdout: "x".repeat(4194305), stderr: "" });
  await assert.rejects(listAsks(), /too much/);
  H.exec = async () => ({ code: 0, stdout: "not json", stderr: "" });
  await assert.rejects(listAsks());
  H.exec = async () => ({ code: 0, stdout: JSON.stringify({ ok: false, asks: [FILE(ID1)] }), stderr: "" });
  await assert.rejects(listAsks(), /no list/);
});

test("cleanAsk strips control characters and bounds the shown strings at the issuer's own 4096-character cap", () => {
  const a = cleanAsk(FILE(ID1, { command: `rm\u0000 -rf\u202e ${"x".repeat(5000)}`, machine: "m\u001bac", project: null, terminal: null }));
  assert.ok(!/[\p{Cc}\p{Cf}]/u.test(a.command));
  assert.equal(Array.from(a.command).length, COMMAND_CHARS);
  assert.equal(COMMAND_CHARS, 4096);
  assert.ok(a.command.endsWith("\u2026"));
  const issuerCut = `${"\u{1F600}".repeat(4095)}\u2026`;
  assert.equal(cleanAsk(FILE(ID1, { command: issuerCut })).command, issuerCut);
  assert.equal(cleanAsk(FILE(ID1, { command: "y".repeat(4096) })).command, "y".repeat(4096));
  assert.equal(cleanAsk(FILE(ID1, { command: "a\tb\nc\r\nd" })).command, "a\u21E5b\u21B5c\u21B5d");
  assert.equal(a.machine, "mac");
  assert.equal(a.project, null);
  assert.equal(cleanAsk(FILE("not-an-id")), null);
  assert.equal(cleanAsk([]), null);
  assert.equal(cleanAsk(FILE(ID1, { names: ["A", "B\nC"] })), null);
  assert.equal(cleanAsk(FILE(ID1, { changed: "yes" })), null);
});

test("an unbroken token longer than the box is split into 64-character pieces on lines of their own, nothing is hidden", () => {
  const long = `${"a".repeat(MAX_TOKEN_CHARS)}${"b".repeat(MAX_TOKEN_CHARS)}${"c".repeat(30)}`;
  assert.deepEqual(splitTokens(`run ${long} now later`), ["run", "a".repeat(64), "b".repeat(64), "c".repeat(30), "now later"]);
  assert.deepEqual(splitTokens("tools/export.sh --since 2026-11-01"), ["tools/export.sh --since 2026-11-01"]);
  assert.deepEqual(splitTokens("x".repeat(64)), ["x".repeat(64)]);
  assert.equal(splitTokens(`a ${"\u{1F600}".repeat(65)}`)[2], "\u{1F600}");
  assert.equal(MAX_TOKEN_CHARS, 64);
});

test("the pinned file and the interpreter reach the model; a malformed interpreter drops the ask", () => {
  const m = askModel(cleanAsk(FILE(ID1, { interpreter: "/bin/bash" })), { session: null, config: CONFIG }, (k) => t("en", k));
  assert.equal(m.file, "/w/patrons/tools/export.sh");
  assert.equal(m.interpreter, "/bin/bash");
  assert.equal(askModel(cleanAsk(FILE(ID1)), { session: null, config: CONFIG }, (k) => t("en", k)).interpreter, null);
  assert.equal(cleanAsk(FILE(ID1, { interpreter: 7 })), null);
  assert.equal(cleanAsk(FILE(ID1, { file: `/${"d".repeat(2000)}` })).file.length, 1024);
});

test("the session is found by the terminal id; none gives the 'outside Herdr' label", () => {
  const ask = cleanAsk(FILE(ID1));
  assert.equal(askSession(ask, [{ address: "w/t/other" }, { address: "w/t/term-7" }]).address, "w/t/term-7");
  assert.equal(askSession(ask, [{ address: "w/t/term-77" }]), null);
  assert.equal(askSession({ ...ask, terminal: null }, [{ address: "w/t/term-7" }]), null);
  const m = askModel(ask, { session: null, config: CONFIG }, (k) => t("en", k));
  assert.equal(m.name, "Outside Herdr");
  assert.equal(m.state, "idle");
  const none = askModel({ ...ask, project: null }, { session: null, config: CONFIG }, (k) => t("en", k));
  assert.equal(none.where, "This Mac · No project");
});

test("a listed ask opens one window keyed by its id and posts one notification; the same ask listed again opens nothing", async () => {
  list(ID1);
  H.terminals = [{ address: "w/t/term-7" }];
  const v = sidebar();
  await v.scanAsks();
  await v.scanAsks();
  assert.equal(H.opened.length, 1);
  const o = H.opened[0];
  assert.equal(o.mod, "patchbay");
  assert.equal(o.kind, "window");
  assert.equal(o.key, `secret-ask-${ID1}`);
  assert.equal(o.width, SECRET_ASK_WIDTH);
  assert.equal(o.props.role, "secretAsk");
  assert.equal(o.props.ask.name, "Loans");
  assert.equal(o.props.ask.state, "working");
  assert.equal(o.props.lang, "en");
  assert.equal(H.notified.length, 1);
  assert.deepEqual(H.notified[0], { title: "Allow access to a secret?", body: "DB_PASSWORD, JIRA_TOKEN · tools/export.sh --since 2026-11-01", level: "warning" });
  list(ID2);
  await v.scanAsks();
  assert.equal(H.opened.length, 2);
  assert.equal(H.opened[1].key, `secret-ask-${ID2}`);
});

test("an ask no longer listed closes its window", async () => {
  list(ID1);
  const v = sidebar();
  await v.scanAsks();
  unlist(ID1);
  await v.scanAsks();
  assert.deepEqual(H.closed, ["ov1"]);
  await v.scanAsks();
  assert.deepEqual(H.closed, ["ov1"]);
});

test("files in the ask folder are never read: a forged ask file opens nothing", async () => {
  writeFileSync(join(asks, `${ID1}.json`), JSON.stringify(FILE(ID1)));
  const v = sidebar();
  await v.scanAsks();
  assert.deepEqual(H.opened, []);
  assert.deepEqual(H.execs.map(([c]) => c).filter((c) => c !== secretBin()), []);
  assert.deepEqual(H.notified, []);
});

test("the config is read from disk when the role has none yet", async () => {
  writeFileSync(join(dir, "data", "patchbay", "config.json"), JSON.stringify({ language: "ru", worlds: [] }));
  list(ID1);
  const v = sidebar();
  v.config = null;
  await v.scanAsks();
  assert.equal(H.opened[0].props.lang, "ru");
  assert.equal(H.opened[0].props.ask.where, "Этот Mac · Без проекта");
});

test("at most three ask windows are open, oldest first; closing one opens the fourth at once, each notifying when its window opens", async () => {
  const now = Date.now();
  for (const n of [5, 1, 4, 2, 3]) list(mkid(n), { at: now + n });
  const v = sidebar();
  await v.scanAsks();
  assert.deepEqual(H.opened.map((o) => o.key), [1, 2, 3].map((n) => `secret-ask-${mkid(n)}`));
  assert.equal(H.notified.length, 3);
  unlist(mkid(1));
  await v.scanAsks();
  assert.equal(H.opened.length, 4);
  assert.equal(H.opened[3].key, `secret-ask-${mkid(4)}`);
  assert.equal(H.notified.length, 4);
  assert.deepEqual(waitingAsks([{ id: "a", at: 2 }, { id: "b", at: 1 }], new Set(), new Set()).map((a) => a.id), ["b", "a"]);
});

function ownerCloses(askId, overlay) {
  const saved = H.props;
  H.props = { role: "secretAsk", overlay, ask: askModel(cleanAsk(FILE(askId)), { session: null, config: CONFIG }, (k) => t("en", k)), lang: "en", dark: true };
  const cx = { notify() {}, spawn: (f) => f(cx), stop_propagation() {}, focus_handle: () => ({ focus() {} }), timer: { after() {} } };
  const w = new Patchbay();
  w.init({}, cx);
  w.secretKeys({ keystroke: "escape" }, cx);
  H.props = saved;
}

test("a dismissed ask stays closed while the issuer lists it, frees its slot, and is forgotten when it leaves the list", async () => {
  for (const n of [1, 2, 3, 4]) list(mkid(n), { at: Date.now() + n });
  const v = sidebar();
  await v.scanAsks();
  assert.equal(H.opened.length, 3);
  ownerCloses(mkid(1), "ov1");
  await v.scanAsks();
  assert.deepEqual(H.opened.map((o) => o.key), [1, 2, 3, 4].map((n) => `secret-ask-${mkid(n)}`));
  assert.deepEqual(H.closed, ["ov1"]);
  await v.scanAsks();
  assert.equal(H.opened.length, 4);
  unlist(mkid(1));
  await v.scanAsks();
  assert.deepEqual(H.closed, ["ov1"]);
  list(mkid(1), { at: Date.now() + 9 });
  unlist(mkid(2));
  await v.scanAsks();
  assert.equal(H.opened.length, 5);
  assert.equal(H.opened[4].key, `secret-ask-${mkid(1)}`);
});

test("no window, no close tick: it runs only while an ask window is open", async () => {
  const handles = [];
  const cx = { spawn: (f) => f(cx), timer: { every: (ms) => { const h = { ms, cancelled: false, cancel() { h.cancelled = true; } }; handles.push(h); return h; } }, sleep: async () => {} };
  const v = sidebar();
  await v.initSecretAsks(cx);
  assert.deepEqual(handles.filter((h) => h.ms < 10000), []);
  list(ID1);
  await v.scanAsks();
  const tick = handles.filter((h) => h.ms < 10000);
  assert.equal(tick.length, 1);
  await v.scanAsks();
  assert.equal(handles.filter((h) => h.ms < 10000).length, 1);
  unlist(ID1);
  await v.scanAsks();
  assert.equal(tick[0].cancelled, true);
  list(ID2);
  await v.scanAsks();
  assert.equal(handles.filter((h) => h.ms < 10000).length, 2);
});

test("a freed slot is filled when the window closes: the open window's tick scans on the closed signal, not on the next poll", async () => {
  list(ID1);
  const ticks = [];
  const cx = { spawn: (f) => f(cx), timer: { every: (ms, f) => { ticks.push([ms, f]); } }, sleep: async () => {} };
  const v = sidebar();
  await v.initSecretAsks(cx);
  await v.scanAsks();
  assert.equal(H.opened.length, 1);
  const tick = ticks.find(([ms]) => ms < 10000)[1];
  await tick(cx);
  assert.equal(H.opened.length, 1);
  list(ID2);
  H.shared[SECRET_ASK_CLOSED] = { at: Date.now() + 1, asks: [] };
  await tick(cx);
  await v.secretRun;
  assert.equal(H.opened.length, 2);
  v.secretWatching = false;
  list(mkid(9));
  H.shared[SECRET_ASK_CLOSED] = { at: Date.now() + 2, asks: [] };
  await tick(cx);
  await v.secretRun;
  assert.equal(H.opened.length, 2);
});

test("after a reload an ask still listed by the issuer opens again", async () => {
  list(ID1);
  await sidebar().scanAsks();
  await sidebar().scanAsks();
  assert.equal(H.opened.length, 2);
});

test("a failing issuer (exit 69) opens nothing, keeps the open windows, and reports once", async () => {
  list(ID1);
  const v = sidebar();
  await v.scanAsks();
  listing = 69;
  const lines = await quiet(async () => { await v.scanAsks(); await v.scanAsks(); });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /69/);
  assert.deepEqual(H.closed, []);
  listing = 0;
  await v.scanAsks();
  listing = 69;
  assert.equal((await quiet(() => v.scanAsks())).length, 1);
});

test("without the patchbay-secret program the role does nothing at all", async () => {
  rmSync(join(dir, "data", "patchbay", "secrets"), { recursive: true });
  const timers = [];
  const cx = { spawn: (f) => f(cx), timer: { every: (...a) => timers.push(a) }, sleep: async () => {} };
  let watched = 0;
  H.watchFolder = () => { watched++; return new Promise(() => {}); };
  list(ID1);
  const v = sidebar();
  await v.initSecretAsks(cx);
  await timers.find(([ms]) => ms === 10000)[1](cx);
  assert.equal(watched, 0);
  assert.deepEqual(H.opened, []);
  assert.deepEqual(H.execs, []);
});

test("two polls at once start one watch loop", async () => {
  const cx = { spawn: (f) => f(cx), timer: { every() {} }, sleep: async () => {} };
  let watched = 0;
  H.watchFolder = () => { watched++; return new Promise(() => {}); };
  const v = sidebar();
  v.secretWatching = false;
  await Promise.all([v.pollAsks(cx), v.pollAsks(cx)]);
  assert.equal(watched, 1);
});

test("a scan that stalled for good does not block the later scans", async () => {
  const v = sidebar();
  v.secretRun = new Promise(() => {});
  v.secretRunAt = Date.now();
  list(ID1);
  v.scanAsks();
  assert.equal(H.opened.length, 0);
  v.secretRunAt = Date.now() - 31000;
  await quiet(() => v.scanAsks());
  assert.equal(H.opened.length, 1);
});

test("an ask is recorded as open before its window opens, so a failing open is not retried on every poll", async () => {
  list(ID1);
  const v = sidebar();
  v.snapshot = () => { throw new Error("no snapshot"); };
  await quiet(async () => { await v.scanAsks(); await v.scanAsks(); });
  assert.equal(H.opened.length, 0);
  assert.ok(v.secretOpen.has(ID1));
});

let focusCalls = 0;
function window(ask = askModel(cleanAsk(FILE(ID1)), { session: null, config: CONFIG }, (k) => t("en", k))) {
  host({ props: { role: "secretAsk", overlay: "ovS", ask, lang: "en", dark: true } });
  const cx = { notify() {}, spawn: (f) => f(cx), stop_propagation() {}, focus_handle: () => ({ focus() { focusCalls++; } }), timer: { after() {} } };
  focusCalls = 0;
  const v = new Patchbay();
  v.init({}, cx);
  return { v, cx };
}

test("once, always and no run patchbay-secret answer with that choice and close the window; Escape answers nothing and only closes", async () => {
  for (const choice of ["once", "always", "no"]) {
    const { v, cx } = window();
    await v.secretAnswer(choice, cx);
    assert.deepEqual(answers(), [[secretBin(), ["answer", ID1, choice]]]);
    assert.deepEqual(H.closed, ["ovS"]);
    assert.equal(H.shared[SECRET_ASK_CLOSED].asks.at(-1).id, ID1);
  }
  const { v, cx } = window();
  v.secretKeys({ keystroke: "escape" }, cx);
  assert.deepEqual(answers(), []);
  assert.deepEqual(H.closed, ["ovS"]);
});

test("Enter in the window sends the answer once through the program and closes the window", async () => {
  const { v, cx } = window();
  v.secretKeys({ keystroke: "enter" }, cx);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(answers(), [[secretBin(), ["answer", ID1, "once"]]]);
  assert.deepEqual(H.closed, ["ovS"]);
});

test("an answer that finds the ask already answered (exit 75) keeps the window open saying so, the sidebar leaves it, Escape closes it", async () => {
  list(ID1);
  const v = sidebar();
  await v.scanAsks();
  const { v: w, cx } = window();
  answerCode = 75;
  await w.secretAnswer("once", cx);
  assert.deepEqual(H.closed, []);
  assert.equal(w.sa.answeredElsewhere, true);
  reset();
  w.renderSecretAsk();
  assert.ok(state.texts.includes(t("en", "secret.ask.answeredElsewhere")));
  assert.equal(state.clicks["pb-ask-once"], undefined);
  unlist(ID1);
  await v.scanAsks();
  assert.deepEqual(H.closed, []);
  w.secretKeys({ keystroke: "escape" }, cx);
  assert.deepEqual(H.closed, ["ovS"]);
});

test("a failed answer stays open with the failure while the issuer still lists the ask, and closes when it does not", async () => {
  list(ID1);
  const { v, cx } = window();
  answerCode = 1;
  await v.secretAnswer("once", cx);
  assert.deepEqual(H.closed, []);
  assert.equal(v.sa.failed, true);
  unlist(ID1);
  await v.secretAnswer("once", cx);
  assert.deepEqual(H.closed, ["ovS"]);
});

test("the answer is run by array arguments with a 130 s timeout, and a malformed id or choice never reaches the program", async () => {
  const seen = [];
  H.exec = async (command, args, options) => { seen.push(options); return { code: 0, stdout: "", stderr: "" }; };
  assert.equal((await answerAsk(ID1, "once")).ok, true);
  assert.equal(seen[0].timeout, 130000);
  assert.equal((await answerAsk("x; rm -rf /", "once")).ok, false);
  assert.equal((await answerAsk(ID1, "maybe")).ok, false);
  assert.equal(seen.length, 1);
  assert.equal(askDir(), asks);
});

test("the window does not take the keyboard on open (a stray Enter must not grant a secret)", () => {
  window();
  assert.equal(focusCalls, 0);
});

const hang = () => {
  const gate = {};
  H.exec = (command, args) => (command === secretBin() && args[0] === "answer" ? new Promise((r) => { gate.release = () => r({ code: 0, stdout: "", stderr: "" }); }) : issuer(command, args));
  return gate;
};

test("while the answer runs the buttons are disabled and a second Enter sends no second request", async () => {
  const { v, cx } = window();
  const gate = hang();
  const first = v.secretAnswer("once", cx);
  v.secretKeys({ keystroke: "enter" }, cx);
  await new Promise((r) => setImmediate(r));
  assert.equal(answers().length, 1);
  reset();
  v.renderSecretAsk();
  assert.equal(state.clicks["pb-ask-once"], undefined);
  gate.release();
  await first;
  assert.deepEqual(H.closed, ["ovS"]);
});

test("an answer that returns after the window was closed does not close it twice", async () => {
  list(ID1);
  const { v, cx } = window();
  const gate = hang();
  const pending = v.secretAnswer("once", cx);
  v.secretKeys({ keystroke: "escape" }, cx);
  gate.release();
  await pending;
  assert.deepEqual(H.closed, ["ovS"]);
});

test("the 10 s poll asks the issuer on every tick while an ask window is open and on every second one with none: the issuer refuses an ask as no-ui once the window has not asked for 30 s, so it never skips two", async () => {
  const { ASKS_POLL_MS, QUIET_POLL_SKIPS_ONE_TICK_MS } = await import("../roles/secret-asks.js");
  const ports = readFileSync(new URL("../../../secrets/Sources/SecretsCore/Ports.swift", import.meta.url), "utf8");
  const forgetsAfterMs = 1000 * Number(/ASKS_POLL_FRESH_SECONDS: Double = (\d+)/.exec(ports)[1]);
  assert.ok(QUIET_POLL_SKIPS_ONE_TICK_MS > ASKS_POLL_MS && QUIET_POLL_SKIPS_ONE_TICK_MS < 2 * ASKS_POLL_MS, "one tick skipped, the next taken");
  assert.ok(2 * ASKS_POLL_MS + ASKS_POLL_MS / 2 < forgetsAfterMs, "with room for a late tick");
  const cx = { spawn() {}, timer: { every() {} }, sleep: async () => {} };
  const asked = () => H.execs.filter(([c, a]) => c === secretBin() && a[0] === "asks").length;
  const v = sidebar();
  v.secretReady();
  v.secretWatching = true;
  await v.pollAsks(cx);
  assert.equal(asked(), 1, "never asked yet");
  v.secretRunAt = Date.now() - ASKS_POLL_MS;
  await v.pollAsks(cx);
  assert.equal(asked(), 1, "nothing open: the tick after an ask is skipped");
  v.secretRunAt = Date.now() - 2 * ASKS_POLL_MS;
  await v.pollAsks(cx);
  assert.equal(asked(), 2, "the second tick asks");
  v.secretOpen.set(ID1, null);
  list(ID1);
  await v.pollAsks(cx);
  assert.equal(asked(), 3, "an ask is open: every tick");
});
