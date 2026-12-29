import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { H } from "./stubs/ui.mjs";
import { ACTS, SIDE, cx, afters, settle, tick, row, ok, forkTerm, branches, kills, panelRuns, tree, entry, rec, doc, keys, opened, freshHost, removeDir,
  readRecords, writeRecords, pushAct, recordsPath } from "./side-stubs.mjs";
import { writeFileSync, readFileSync } from "node:fs";
import { t } from "../lib/i18n.js";

const { sideInit } = await import("../roles/side-acts.js");

after(removeDir);
beforeEach(freshHost);

const ids = () => (readRecords()?.branches ?? []).map((b) => b.id);
const take = async (k) => { k.sideTick(cx); await settle(); };
const savedEntry = (o = {}) => entry({ id: "r1", conv: "c-r1", saved: true, resumed: true, ...o });

async function shown(records = doc(rec("r1"), rec("r2", { usedAt: 5 }))) {
  writeRecords(records);
  const k = await opened(keys([row()], records));
  H.hcResult = ok("t52");
  return k;
}

test("act new: the tab's process is killed, then a new branch is forked", async () => {
  const k = await shown();
  pushAct({ tab: "t1", act: "new" });
  k.sideTick(cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  await settle();
  assert.ok(H.hcs[1].includes("--fork-session"));
  assert.deepEqual([branches().t1.addr, branches().t1.saved, branches().t1.quote], ["t52", false, ""]);
});

test("act reply: a new branch whose entry carries the quote cut to 600", async () => {
  const k = await shown();
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: "q".repeat(700) });
  await take(k);
  assert.equal(kills().length, 1);
  assert.equal(branches().t1.quote, "q".repeat(600));
  assert.equal(branches().t1.resumed, false);
});

test("act reply with no branch in the focused tab: a new branch with the quote, shown and given the keyboard", async () => {
  const k = keys([row()], doc());
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: "the answer" });
  await take(k);
  assert.equal(H.hcs.length, 1);
  assert.ok(H.hcs[0].includes("--fork-session"));
  assert.deepEqual([branches().t1.addr, branches().t1.quote, branches().t1.saved], ["t51", "the answer", false]);
  afters().at(-1)[1]();
  assert.ok(H.runs.some(([n]) => n === "patchbay-chat.side-focus"));
});

test("act reply forks the session at the act's address, not the focused one", async () => {
  H.focused = { tab: "t1", pane: "p2", terminal: "a2", cwd: "/work" };
  const k = keys([row(), row({ id: "s2", address: "a2", name: "Other" })], doc());
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: "the answer" });
  await take(k);
  assert.ok(H.hcs[0].includes("s1"));
  assert.ok(!H.hcs[0].includes("s2"));
  assert.equal(branches().t1.parent, "s1");
});

test("act reply with an address that is not a forkable row of the tab does nothing", async () => {
  const k = keys([row(), row({ id: "s3", tab: "t2", address: "a3" }), row({ id: "s4", address: "a4", agent: "shell" })], doc());
  pushAct({ tab: "t1", act: "reply", addr: "a9", quote: "q" });
  pushAct({ tab: "t1", act: "reply", addr: "a3", quote: "q" });
  pushAct({ tab: "t1", act: "reply", addr: "a4", quote: "q" });
  pushAct({ tab: "t1", act: "reply", quote: "q" });
  await take(k);
  assert.deepEqual([H.hcs.length, branches().t1], [0, undefined]);
});

test("a quote is cut by code points and trimmed: the entry's and the saved record's are the same, no half a character", async () => {
  const k = keys([row()], doc());
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: `  ${"😀".repeat(599)} x${"😀".repeat(300)}` });
  await take(k);
  const e = branches().t1;
  assert.equal(e.quote, "😀".repeat(599));
  pushAct({ tab: "t1", act: "said", id: e.id, text: "why?", cut: e.startedAt, conv: e.conv });
  await take(k);
  const saved = readRecords().branches.find((b) => b.id === e.id);
  assert.equal(saved.quote, e.quote);
  assert.equal(Array.from(saved.quote).length, 599);
  assert.doesNotMatch(saved.quote, /[\ud800-\udfff]/u);
});

test("act open: an unknown record does nothing; a known one is resumed after the process is killed", async () => {
  const k = await shown();
  pushAct({ tab: "t1", act: "open", id: "nope" });
  await take(k);
  assert.deepEqual([kills().length, H.hcs.length], [0, 1]);
  pushAct({ tab: "t1", act: "open", id: "r2" });
  await take(k);
  assert.equal(kills().length, 1);
  assert.ok(H.hcs[1].includes("c-r2"));
  assert.deepEqual([branches().t1.id, branches().t1.addr, branches().t1.startedAt], ["r2", "t52", 5]);
});

test("a branch shown in another tab is not opened here", async () => {
  const records = doc(rec("r1", { usedAt: 20 }), rec("r2", { usedAt: 5 }));
  H.shared[SIDE] = { at: 1, branches: { t2: savedEntry({ addr: "t60" }) } };
  const k = await shown(records);
  assert.ok(H.hcs[0].includes("c-r2"), "⌘. skips the busy one");
  assert.deepEqual(branches().t1.rows.map((r) => [r.id, r.busy]), [["r1", true], ["r2", false]]);
  pushAct({ tab: "t1", act: "open", id: "r1" });
  await take(k);
  assert.deepEqual([kills().length, H.hcs.length, branches().t1.id], [0, 1, "r2"]);
});

test("act remove: the record leaves the file; the shown one becomes list-only with fresh rows", async () => {
  const k = await shown();
  assert.equal(branches().t1.id, "r1");
  pushAct({ tab: "t1", act: "remove", id: "r1" });
  await take(k);
  assert.deepEqual(ids(), ["r2"]);
  assert.equal(kills().length, 1);
  assert.deepEqual(branches().t1, entry({ id: null, addr: null, conv: null, startedAt: 0,
    rows: [{ id: "r2", title: "T r2", usedAt: 5, busy: false }] }));
});

test("act remove of a record not shown: only the file changes", async () => {
  const k = await shown();
  pushAct({ tab: "t1", act: "remove", id: "r2" });
  await take(k);
  assert.deepEqual(ids(), ["r1"]);
  assert.deepEqual([kills().length, branches().t1.addr], [0, "t51"]);
  assert.deepEqual(branches().t1.rows.map((r) => r.id), ["r1"]);
});

test("act remove of the parent's last record: a new branch is forked instead", async () => {
  const k = await shown(doc(rec("r1")));
  pushAct({ tab: "t1", act: "remove", id: "r1" });
  await take(k);
  assert.deepEqual(ids(), []);
  assert.ok(H.hcs[1].includes("--fork-session"));
  assert.deepEqual([branches().t1.addr, branches().t1.saved], ["t52", false]);
});

test("act said in an unsaved branch with a known conv: the record is written and the entry saved", async () => {
  const k = await opened();
  const e = branches().t1;
  const before = Date.now();
  pushAct({ tab: "t1", act: "said", id: e.id, text: "  how   about\nthis ", cut: 777, conv: null });
  await take(k);
  const [r] = readRecords().branches;
  assert.ok(r.usedAt >= before);
  assert.deepEqual({ ...r, usedAt: 0 }, { id: e.id, conv: e.conv, parent: "s1", agent: "claude", title: "how about this", quote: "",
    createdAt: e.startedAt, cutAt: 777, usedAt: 0 });
  assert.deepEqual([branches().t1.saved, branches().t1.title], [true, "how about this"]);
  assert.deepEqual(branches().t1.rows.map((x) => x.id), [e.id]);
});

test("act said with the conv unknown: the text waits in the entry until an act brings the conv", async () => {
  const k = keys();
  H.shared[SIDE] = { at: 1, branches: { t1: entry({ conv: null, quote: "the quote" }) } };
  H.terminals.push(forkTerm());
  pushAct({ tab: "t1", act: "said", id: "r0", text: "first", cut: 30, conv: null });
  await take(k);
  assert.equal(readRecords(), null);
  assert.deepEqual(branches().t1.pending, { text: "first", cut: 30 });
  pushAct({ tab: "t1", act: "said", id: "r0", text: "second", cut: 40, conv: "c-late" });
  await take(k);
  const [r] = readRecords().branches;
  assert.deepEqual([r.conv, r.title, r.quote, r.cutAt], ["c-late", "«the quote»", "the quote", 30]);
  assert.equal(branches().t1.saved, true);
  assert.equal(branches().t1.pending, undefined);
});

test("act said in a saved branch: the record's usedAt is touched", async () => {
  const k = await shown();
  const before = Date.now();
  pushAct({ tab: "t1", act: "said", id: "r1", text: "x", cut: 9, conv: "c-r1" });
  await take(k);
  const r1 = readRecords().branches.find((b) => b.id === "r1");
  assert.ok(r1.usedAt >= before);
  assert.equal(readRecords().branches.length, 2);
});

test("records are only removed by hand: a forget act (the old prune of session records) removes nothing", async () => {
  writeRecords(doc(rec("r1"), rec("r2", { parent: "s9" })));
  const k = keys([row()], doc(rec("r1"), rec("r2", { parent: "s9" })));
  pushAct({ act: "forget", parents: ["s9", "s1"] });
  pushAct({ tab: "t1", act: "forget", parents: ["s9"] });
  await take(k);
  assert.deepEqual(ids(), ["r1", "r2"]);
  assert.deepEqual(k.sideDoc.branches.map((b) => b.id), ["r1", "r2"]);
});

test("acts older than LATE are dropped, except said", async () => {
  const k = await shown(doc(rec("r1"), rec("r2", { parent: "s9" })));
  const old = Date.now() - 5000;
  pushAct({ tab: "t1", act: "new" }, old);
  pushAct({ tab: "t1", act: "said", id: "r1", text: "x", cut: 1, conv: "c-r1" }, old + 1);
  pushAct({ tab: "t1", act: "remove", id: "r2" }, old + 2);
  await take(k);
  assert.deepEqual([kills().length, H.hcs.length], [0, 1]);
  assert.deepEqual(ids(), ["r1", "r2"]);
  assert.ok(readRecords().branches[0].usedAt > 10);
});

test("while a start is in flight for the tab: ⌘., ⌘⇧. and the acts new, open, reply do nothing", async () => {
  const k = await shown();
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  k.sideNew(cx);
  await tick();
  k.side(cx);
  k.sideNew(cx);
  pushAct({ tab: "t1", act: "new" });
  pushAct({ tab: "t1", act: "open", id: "r2" });
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: "q" });
  k.sideTick(cx);
  assert.equal(H.hcs.length, 2);
  answer(ok("t52"));
  await settle();
  assert.equal(H.hcs.length, 2);
  assert.equal(branches().t1.addr, "t52");
});

test("every write republishes rows in every entry of the parent, busy from the entries", async () => {
  H.shared[SIDE] = { at: 1, branches: { t2: savedEntry({ addr: "t60", id: "r2", conv: "c-r2" }) } };
  const k = await shown();
  pushAct({ tab: "t1", act: "remove", id: "r1" });
  await take(k);
  assert.deepEqual(branches().t2.rows, [{ id: "r2", title: "T r2", usedAt: 5, busy: false }]);
  assert.deepEqual(branches().t1.rows, [{ id: "r2", title: "T r2", usedAt: 5, busy: true }]);
});

test("two acts in one tick are both taken", async () => {
  H.shared[SIDE] = { at: 1, branches: { t2: entry({ id: "r9", addr: "t60", conv: "c-r9", parentAddr: "a1" }) } };
  H.terminals.push(forkTerm({ address: "t60" }));
  const k = await shown();
  const at = Date.now();
  pushAct({ tab: "t2", act: "said", id: "r9", text: "hello", cut: 3, conv: null }, at);
  pushAct({ tab: "t1", act: "close" }, at + 1);
  await take(k);
  assert.deepEqual(ids(), ["r1", "r2", "r9"]);
  assert.equal(branches().t1, undefined);
  assert.equal(branches().t2.saved, true);
});

test("writes are one at a time and in order: an edit made during a write is kept", async () => {
  const k = await shown(doc(rec("r1"), rec("r2"), rec("r3")));
  pushAct({ tab: "t1", act: "remove", id: "r2" });
  k.sideTick(cx);
  pushAct({ tab: "t1", act: "remove", id: "r3" });
  k.sideTick(cx);
  await settle();
  assert.deepEqual(ids(), ["r1"]);
  assert.deepEqual(k.sideDoc.branches.map((b) => b.id), ["r1"]);
});

test("a records file that is not JSON is never overwritten", async () => {
  const k = await shown();
  writeFileSync(recordsPath(), "{broken");
  const orig = console.log;
  console.log = () => {};
  try {
    pushAct({ tab: "t1", act: "remove", id: "r2" });
    await take(k);
  } finally { console.log = orig; }
  assert.equal(readFileSync(recordsPath(), "utf8"), "{broken");
});

test("sideInit: the records are read and commands made before this copy started are never replayed", async () => {
  writeRecords(doc(rec("r1")));
  H.shared[SIDE] = { at: 1, branches: { t1: savedEntry() } };
  H.terminals.push(forkTerm());
  H.shared[ACTS] = { acts: [{ at: Date.now() - 100, tab: "t1", act: "new" }, { at: Date.now() + 50, tab: "t1", act: "remove", id: "r1" }] };
  const k = keys([row()], null);
  sideInit(k, cx);
  assert.equal(k.sideDoc, null);
  await settle();
  assert.deepEqual(k.sideDoc.branches.map((b) => b.id), ["r1"]);
  await take(k);
  assert.deepEqual(ids(), ["r1"]);
  assert.deepEqual([H.hcs, kills()], [[], []]);
});

test("acts wait while the records are not read yet", async () => {
  const k = keys([row()], null);
  writeRecords(doc(rec("r1")));
  pushAct({ tab: "t1", act: "remove", id: "r1" });
  await take(k);
  assert.deepEqual(ids(), ["r1"]);
  k.sideDoc = doc(rec("r1"));
  await take(k);
  assert.deepEqual(ids(), []);
});

test("a message sent just before ⌘. is still saved", async () => {
  const k = await opened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "said", id: e.id, text: "first words", cut: 3, conv: null });
  k.side(cx);
  await settle();
  assert.deepEqual(ids(), [e.id]);
  assert.deepEqual(branches(), {});
});

test("a message sent just before ⌘⇧. is still saved", async () => {
  const k = await opened();
  const e = branches().t1;
  H.hcResult = ok("t52");
  pushAct({ tab: "t1", act: "said", id: e.id, text: "first words", cut: 3, conv: null });
  k.sideNew(cx);
  await settle();
  assert.deepEqual(ids(), [e.id]);
  assert.equal(branches().t1.addr, "t52");
  assert.deepEqual(branches().t1.rows.map((r) => r.id), [e.id]);
});

test("a close taken while a start is in flight: the start's result is dropped and its fork killed", async () => {
  const k = await shown();
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  pushAct({ tab: "t1", act: "new" });
  k.sideTick(cx);
  await tick();
  pushAct({ tab: "t1", act: "close" });
  k.sideTick(cx);
  assert.deepEqual(branches(), {});
  H.terminals.push(forkTerm({ address: "t52" }));
  answer(ok("t52"));
  await settle();
  assert.deepEqual(branches(), {});
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }], ["terminal.kill", { terminal: "t52" }]]);
  assert.equal(k.sideStarting.size, 0);
});

test("a record being opened in one tab is busy for every other tab", async () => {
  const records = doc(rec("r1", { usedAt: 20 }), rec("r2", { usedAt: 5 }));
  writeRecords(records);
  const k = keys([row(), row({ tab: "t2", address: "b1" })], records);
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  k.side(cx);
  await tick();
  assert.ok(H.hcs[0].includes("c-r1"));
  assert.ok(k.sideBusy("t2").has("r1"));
  H.focused = { tab: "t2", pane: "p2", terminal: "b1", cwd: "/work" };
  H.hcResult = ok("t53");
  k.side(cx);
  await tick();
  assert.ok(H.hcs[1].includes("c-r2"));
  answer(ok("t52"));
  await settle();
  assert.deepEqual([branches().t1.id, branches().t2.id], ["r1", "r2"]);
});

test("remove of a record another tab shows or is opening does nothing", async () => {
  const records = doc(rec("r1", { usedAt: 20 }), rec("r2", { usedAt: 5 }));
  H.shared[SIDE] = { at: 1, branches: { t2: savedEntry({ addr: "t60" }) } };
  const k = await shown(records);
  pushAct({ tab: "t1", act: "remove", id: "r1" });
  await take(k);
  assert.deepEqual(ids(), ["r1", "r2"]);
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  pushAct({ tab: "t1", act: "new" });
  k.sideTick(cx);
  await tick();
  H.shared[SIDE].branches.t2 = entry({ id: null, addr: null, conv: null });
  k.sideOpening.set("t2", "r2");
  pushAct({ tab: "t1", act: "remove", id: "r2" });
  k.sideTick(cx);
  answer(ok("t52"));
  await settle();
  assert.deepEqual(ids(), ["r1", "r2"]);
});

test("a first message queued before a reload is still recorded", async () => {
  H.shared[SIDE] = { at: 1, branches: { t1: entry({ id: "r5", conv: "c-r5" }) } };
  H.terminals.push(forkTerm());
  H.shared[ACTS] = { acts: [{ at: Date.now() - 4000, tab: "t1", act: "said", id: "r5", text: "hello there", cut: 4, conv: null },
    { at: Date.now() - 3000, tab: "t1", act: "new" }] };
  const k = keys([row()], null);
  sideInit(k, cx);
  await settle();
  assert.deepEqual(ids(), ["r5"]);
  assert.equal(branches().t1.saved, true);
  assert.deepEqual([H.hcs.length, kills().length], [0, 0]);
});

test("an ended entry's launch time is forgotten", async () => {
  const k = await opened();
  assert.ok(k.sideLaunched.has("t51"));
  k.side(cx);
  assert.equal(k.sideLaunched.has("t51"), false);
  await opened(k);
  H.hcResult = ok("t52");
  k.sideNew(cx);
  assert.equal(k.sideLaunched.has("t51"), false);
  await settle();
});

const quietly = async (f) => {
  const orig = console.log;
  console.log = () => {};
  try { await f(); } finally { console.log = orig; }
};
const notSavedNotices = () => H.notified.filter((n) => n.title === t("en", "side.notSaved") && n.level === "error").length;

test("a said whose write fails (a file that is not JSON): the entry stays unsaved with its text, one notice; the next said writes it", async () => {
  const k = await opened();
  const e = branches().t1;
  writeRecords(doc());
  writeFileSync(recordsPath(), "{broken");
  await quietly(async () => {
    pushAct({ tab: "t1", act: "said", id: e.id, text: "first", cut: 3, conv: null });
    await take(k);
    assert.deepEqual([branches().t1.saved, branches().t1.pending, branches().t1.rows], [false, { text: "first", cut: 3 }, []]);
    assert.deepEqual(k.sideDoc.branches, []);
    pushAct({ tab: "t1", act: "said", id: e.id, text: "second", cut: 9, conv: null });
    await take(k);
  });
  assert.equal(notSavedNotices(), 1);
  assert.equal(branches().t1.saved, false);
  writeRecords(doc());
  pushAct({ tab: "t1", act: "said", id: e.id, text: "third", cut: 12, conv: null });
  await take(k);
  assert.deepEqual([branches().t1.saved, branches().t1.pending, branches().t1.title], [true, undefined, "first"]);
  assert.deepEqual(readRecords().branches.map((b) => [b.id, b.cutAt]), [[e.id, 3]]);
});

test("a said whose write is refused every try (CAS exhausted): unsaved; the tick tries again, not sooner than its pause", async () => {
  const k = await opened();
  const e = branches().t1;
  H.failWrites = 3;
  await quietly(async () => {
    pushAct({ tab: "t1", act: "said", id: e.id, text: "first", cut: 3, conv: null });
    await take(k);
  });
  assert.deepEqual([branches().t1.saved, readRecords(), notSavedNotices()], [false, null, 1]);
  await take(k);
  assert.equal(readRecords(), null, "not again at once");
  k.sideRetryAt.set(e.id, Date.now() - 5000);
  await take(k);
  assert.deepEqual([branches().t1.saved, readRecords().branches.map((b) => b.id), notSavedNotices()], [true, [e.id], 1]);
});

test("act said never takes the parent's conversation id for the branch's", async () => {
  const k = keys();
  H.shared[SIDE] = { at: 1, branches: { t1: entry({ conv: null }) } };
  H.terminals.push(forkTerm());
  pushAct({ tab: "t1", act: "said", id: "r0", text: "first", cut: 30, conv: "s1" });
  await take(k);
  assert.equal(readRecords(), null);
  assert.deepEqual([branches().t1.conv, branches().t1.pending], [null, { text: "first", cut: 30 }]);
});

test("act remove of the record being opened in this same tab does nothing", async () => {
  const k = await shown();
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  pushAct({ tab: "t1", act: "open", id: "r2" });
  k.sideTick(cx);
  await tick();
  pushAct({ tab: "t1", act: "remove", id: "r2" });
  k.sideTick(cx);
  answer(ok("t52"));
  await settle();
  assert.deepEqual(ids(), ["r1", "r2"]);
  assert.deepEqual([branches().t1.id, branches().t1.addr], ["r2", "t52"]);
});

async function staleParent() {
  const records = doc(rec("r1"), rec("x1", { parent: "s2" }));
  writeRecords(records);
  const k = keys([row({ id: "s2" })], records);
  H.shared[SIDE] = { at: 1, branches: { t1: savedEntry({ addr: "t51" }) } };
  H.terminals.push(forkTerm());
  H.hcResult = ok("t52");
  return k;
}

test("⌘⇧. forks the focused session's conversation, not the entry's older parent; the list is that conversation's", async () => {
  const k = await staleParent();
  k.sideNew(cx);
  await settle();
  assert.ok(H.hcs[0].includes("s2"));
  assert.ok(!H.hcs[0].includes("s1"));
  assert.deepEqual([branches().t1.parent, branches().t1.addr], ["s2", "t52"]);
  assert.deepEqual(branches().t1.rows.map((r) => r.id), ["x1"]);
});

test("act new forks the focused session's conversation, not the entry's older parent", async () => {
  const k = await staleParent();
  pushAct({ tab: "t1", act: "new" });
  await take(k);
  assert.ok(H.hcs[0].includes("s2"));
  assert.deepEqual(branches().t1.parent, "s2");
});

test("a list-only entry goes when its parent's terminal ended or its tab is gone; the shown panel is restored", async () => {
  const k = keys([row()], doc(rec("r1")));
  H.shared[SIDE] = { at: 1, branches: { t1: entry({ id: null, addr: null, conv: null }),
    t9: entry({ id: null, addr: null, conv: null, parentAddr: "a2" }), t2: entry({ id: null, addr: null, conv: null, parentAddr: "a2" }) } };
  H.terminals.push({ address: "a2", labels: {}, state: "live" });
  H.terminals[0].state = "exited";
  H.tree = tree("side", false);
  k.sideTick(cx);
  k.sideTick(cx);
  assert.deepEqual(Object.keys(branches()), ["t2"]);
  assert.ok(panelRuns().some(([n, a]) => n === "layout.select" && a.child === "files"));
  await settle();
  assert.equal(readRecords(), null);
});
