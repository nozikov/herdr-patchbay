import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { H } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { agentFlags } from "../lib/models.js";
import { t } from "../lib/i18n.js";
import { cx, settle, row, forkTerm, branches, kills, tree, rec, doc, keys, freshHost, removeDir, readRecords, writeRecords,
  pushAct } from "./side-stubs.mjs";

after(removeDir);
beforeEach(() => {
  freshHost();
  H.programs = [{ key: "claude", run: ["/bin/claude"], installed: true }, { key: "codex", run: ["/bin/codex"], installed: true }];
});

const PARENT = "019a0000-0000-7000-8000-000000000001";
const FORK = "019a0000-0000-7000-8000-000000000002";
const codexRow = (o = {}) => row({ id: PARENT, agent: "codex", ...o });
const flags = () => agentFlags("codex", parseConfig("{}", "/h").chat);
const argvOf = (n = 0) => H.hcs[n].slice(H.hcs[n].indexOf("--") + 1);
const take = async (k) => { k.sideTick(cx); await settle(); };

async function codexOpened(records = doc()) {
  const k = keys([codexRow()], records);
  k.side(cx);
  await settle();
  const line = argvOf();
  H.terminals.push(forkTerm({ argv: line, foreground: { argv: line }, labels: { "patchbay.side": PARENT }, program: { key: "codex", agent: true } }));
  H.tree = tree("side", false);
  H.runs.length = 0;
  return k;
}

test("⌘. on a Codex session: the program's run, its flags, the fork line, and an entry whose conv is not known yet", async () => {
  await codexOpened();
  assert.deepEqual(argvOf(), ["/bin/codex", ...flags(), "-c", "patchbay_side=true", "fork", PARENT]);
  assert.equal(H.hcs[0][H.hcs[0].indexOf("--cwd") + 1], "/work");
  const e = branches().t1;
  assert.deepEqual([e.agent, e.parent, e.conv, e.saved, e.resumed], ["codex", PARENT, null, false, false]);
});

test("a press that cannot fork because the session's id is not known yet says so, once per press: ⌘., ⌘⇧. and reply", async () => {
  const bare = codexRow({ id: "t-a1-42", bare: true });
  const k = keys([bare]);
  H.tree = tree("files", true);
  k.side(cx);
  k.sideNew(cx);
  pushAct({ tab: "t1", act: "reply", addr: "a1", quote: "q" });
  k.sideTick(cx);
  await settle();
  assert.deepEqual(H.hcs, []);
  assert.deepEqual(branches(), {});
  assert.deepEqual(H.notified.map((n) => [n.title, n.level]), Array(3).fill([t("en", "side.failed"), "error"]));
});

test("a Codex branch is recorded once its conversation id is known", async () => {
  const k = await codexOpened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "said", id: e.id, text: "first question", cut: 50, conv: null });
  await take(k);
  assert.equal(readRecords(), null);
  assert.deepEqual(branches().t1.pending, { text: "first question", cut: 50 });
  pushAct({ tab: "t1", act: "said", id: e.id, text: "second", cut: 60, conv: FORK });
  await take(k);
  const [r] = readRecords().branches;
  assert.deepEqual([r.id, r.conv, r.parent, r.agent, r.title, r.cutAt], [e.id, FORK, PARENT, "codex", "first question", 50]);
  assert.deepEqual([branches().t1.conv, branches().t1.saved, branches().t1.pending], [FORK, true, undefined]);
});

test("act conv: a Codex branch with one message is saved as soon as its conversation is found", async () => {
  const k = await codexOpened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "said", id: e.id, text: "only one", cut: 50, conv: null });
  await take(k);
  assert.equal(readRecords(), null);
  pushAct({ tab: "t1", act: "conv", id: e.id, conv: FORK });
  await take(k);
  const [r] = readRecords().branches;
  assert.deepEqual([r.conv, r.title, r.cutAt, r.createdAt], [FORK, "only one", 50, e.startedAt]);
  assert.deepEqual([branches().t1.conv, branches().t1.saved], [FORK, true]);
});

test("act conv before any message: the entry learns its conv and the first message writes the record at once", async () => {
  const k = await codexOpened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "conv", id: e.id, conv: FORK });
  await take(k);
  assert.equal(readRecords(), null);
  assert.deepEqual([branches().t1.conv, branches().t1.saved], [FORK, false]);
  pushAct({ tab: "t1", act: "said", id: e.id, text: "now", cut: 70, conv: null });
  await take(k);
  assert.deepEqual(readRecords().branches.map((r) => [r.conv, r.title]), [[FORK, "now"]]);
});

test("act conv never replaces a known conv, never takes the parent's id, and needs a known entry", async () => {
  const k = await codexOpened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "conv", id: e.id, conv: PARENT });
  pushAct({ tab: "t1", act: "conv", id: "nope", conv: FORK });
  await take(k);
  assert.equal(branches().t1.conv, null);
  pushAct({ tab: "t1", act: "conv", id: e.id, conv: FORK });
  pushAct({ tab: "t1", act: "conv", id: e.id, conv: "019a0000-0000-7000-8000-000000000003" });
  await take(k);
  assert.equal(branches().t1.conv, FORK);
});

test("hiding a Codex branch before its conversation is known leaves the records file unchanged", async () => {
  const kept = doc(rec("r9", { parent: "s9" }));
  writeRecords(kept);
  const k = await codexOpened(kept);
  pushAct({ tab: "t1", act: "said", id: branches().t1.id, text: "lost", cut: 50, conv: null });
  await take(k);
  k.side(cx);
  await settle();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
  assert.deepEqual(readRecords(), kept);
});

test("reopening a Codex record resumes its own conversation with the marked line", async () => {
  const k = keys([codexRow()], doc(rec("r1", { parent: PARENT, agent: "codex", conv: FORK, cutAt: 7, title: "Why" })));
  k.side(cx);
  await settle();
  assert.deepEqual(argvOf(), ["/bin/codex", ...flags(), "-c", "patchbay_side=true", "resume", FORK]);
  const e = branches().t1;
  assert.deepEqual([e.id, e.conv, e.startedAt, e.saved, e.resumed], ["r1", FORK, 7, true, true]);
});

test("a resumed Codex branch revived by the core as a plain codex resume is ended once it ran", async () => {
  const k = keys([codexRow()], doc(rec("r1", { parent: PARENT, agent: "codex", conv: FORK })));
  k.side(cx);
  await settle();
  const line = argvOf();
  H.terminals.push(forkTerm({ argv: line, foreground: { argv: line }, labels: { "patchbay.side": PARENT }, program: { key: "codex", agent: true } }));
  k.sideTick(cx);
  H.terminals[1].foreground = { argv: ["codex", "resume", FORK] };
  k.sideTick(cx);
  k.sideTick(cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
});
