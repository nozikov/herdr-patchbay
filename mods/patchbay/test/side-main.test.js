import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { agentFlags } from "../lib/models.js";
import { SIDE_PROMPT } from "../lib/side.js";
import { SIDE, cx, afters, settle, tick, row, ok, forkTerm, branches, kills, panelRuns, tree, entry, rec, doc, keys, opened,
  freshHost, removeDir, readRecords, pushAct } from "./side-stubs.mjs";

after(removeDir);
beforeEach(freshHost);

test("⌘. from Terminal: one hidden hc run with the exact args, the entry, the panel on side, the composer focused", async () => {
  const before = Date.now();
  keys().side(cx);
  await settle();
  const flags = agentFlags("claude", parseConfig("{}", "/h").chat);
  const conv = H.hcs[0][H.hcs[0].indexOf("--session-id") + 1];
  assert.match(conv, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(H.hcs, [["run", "--json", "--bg", "--no-parent", "--no-notify", "--label", "patchbay.side=s1", "--cwd", "/work", "--",
    "/bin/claude", ...flags, "--resume", "s1", "--fork-session", "--session-id", conv, "--append-system-prompt", SIDE_PROMPT]]);
  const e = branches().t1;
  assert.match(e.id, new RegExp(`^${e.startedAt}-[0-9a-f]{8}$`));
  assert.deepEqual({ ...e, startedAt: 0 }, entry({ id: e.id, conv, startedAt: 0 }));
  assert.ok(e.startedAt >= before && e.startedAt <= Date.now());
  assert.ok(H.shared[SIDE].at >= before);
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "side" }], ["layout.show", { id: "panel" }]]);
  assert.equal(afters().length, 1);
  assert.equal(H.runs.some(([n]) => n === "patchbay-chat.side-focus"), false, "after a moment, not at once");
  afters()[0][1]();
  assert.ok(H.runs.some(([n]) => n === "patchbay-chat.side-focus"));
  assert.deepEqual(H.runs.filter(([n]) => n === "terminal.open"), [], "no visible pane");
});

test("⌘. from Chat (no terminal focused): the tab's session, the same run, the view left alone", async () => {
  H.focused = { tab: "t1", pane: null, terminal: null, cwd: null };
  keys().side(cx);
  await settle();
  assert.equal(H.hcs.length, 1);
  assert.equal(H.hcs[0][8], "/work");
  assert.equal(branches().t1.parentAddr, "a1");
  assert.equal(H.runs.some(([n, a]) => n === "layout.select" && a.stack === "work-view"), false);
});

test("a shell pane focused in a Claude tab: the tab's session is the one branched", async () => {
  H.focused = { tab: "t1", pane: "p2", terminal: "sh1", cwd: "/elsewhere" };
  keys().side(cx);
  await settle();
  assert.equal(H.hcs.length, 1);
  assert.equal(branches().t1.parent, "s1");
});

test("the run starts in the session's folder, not the focused one", async () => {
  H.focused = { tab: "t1", pane: "p1", terminal: "a1", cwd: "/elsewhere" };
  keys([row({ cwd: "/session" })]).side(cx);
  await settle();
  assert.equal(H.hcs[0][8], "/session");
});

test("nothing for an agent without branches, a row without an id or address, no tab, or a layout without the panel to show it in", async () => {
  keys([row({ agent: "opencode" })]).side(cx);
  keys([row({ id: null })]).side(cx);
  keys([row({ address: null })]).side(cx);
  H.focused = { tab: null, pane: null, terminal: null };
  keys().side(cx);
  H.focused = { tab: "t1", pane: "p1", terminal: "a1", cwd: "/work" };
  H.tree = { id: "root", children: [{ id: "main" }] };
  keys().side(cx);
  await settle();
  assert.deepEqual(H.hcs, []);
  assert.deepEqual(H.runs, []);
});

test("⌘. twice before hc run answers: one run, one entry, as the tab is marked as starting before the async lookup", async () => {
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  const k = keys();
  k.side(cx);
  k.side(cx);
  await new Promise((r) => setTimeout(r, 0));
  k.side(cx);
  assert.equal(H.hcs.length, 1);
  answer(ok());
  await settle();
  assert.equal(H.hcs.length, 1);
  assert.deepEqual(Object.keys(branches()), ["t1"]);
});

test("a failed run, or one without an address: no entry, no panel, a toast; ⌘. can try again", async () => {
  for (const r of [{ code: 1, stdout: "", stderr: "boom" }, { code: 0, stdout: "not json", stderr: "" }, () => Promise.reject(new Error("x"))]) {
    H.hcResult = r;
    H.notified.length = 0;
    const logged = [], orig = console.log;
    console.log = (...a) => logged.push(a.join(" "));
    try {
      keys().side(cx);
      await settle();
    } finally { console.log = orig; }
    assert.deepEqual(branches(), {});
    assert.deepEqual(panelRuns(), []);
    assert.equal(H.notified.length, 1);
    assert.equal(H.notified[0].title, "Couldn't open the side branch");
    assert.ok(logged.some((l) => l.startsWith("patchbay: side:")), logged.join("|"));
  }
  const k = keys();
  k.side(cx);
  await settle();
  H.hcResult = ok();
  k.side(cx);
  await settle();
  assert.deepEqual(Object.keys(branches()), ["t1"], "the guard was cleared");
});

test("⌘. again: the fork killed, the entry removed, the panel back to what it showed (Files, hidden)", async () => {
  const k = await opened();
  k.side(cx);
  await settle();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "files" }], ["layout.hide", { id: "panel" }]]);
  assert.deepEqual(H.hcs.length, 1, "no new run");
  assert.equal(readRecords(), null, "the record file is not written");
});

test("closing restores a shown panel without hiding it", async () => {
  H.tree = tree("changes", false);
  const k = await opened();
  k.side(cx);
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "changes" }]]);
});

test("⌘. while the panel shows something else: the branch is shown again, nothing killed or started", async () => {
  const k = await opened();
  H.tree = tree("files", false);
  k.side(cx);
  assert.deepEqual([kills().length, H.hcs.length, branches().t1.addr], [0, 1, "t51"]);
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "side" }], ["layout.show", { id: "panel" }]]);
  afters().at(-1)[1]();
  assert.ok(H.runs.some(([n]) => n === "patchbay-chat.side-focus"));
});

test("⌘. while the panel is hidden: the branch is shown again; ⌘. once more hides it", async () => {
  const k = await opened();
  H.tree = tree("side", true);
  k.side(cx);
  assert.deepEqual([kills().length, H.hcs.length], [0, 1]);
  assert.deepEqual(panelRuns().at(-1), ["layout.show", { id: "panel" }]);
  H.tree = tree("side", false);
  k.side(cx);
  assert.deepEqual([kills().length, branches().t1], [1, undefined]);
});

test("the panel's × (act close) hides that tab's branch; an act older than LATE does not", async () => {
  const k = await opened();
  pushAct({ tab: "t1", act: "close" }, Date.now() - 5000);
  k.sideTick(cx);
  assert.deepEqual(kills(), []);
  pushAct({ tab: "t1", act: "close" });
  k.sideTick(cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
  k.sideTick(cx);
  assert.equal(kills().length, 1, "once");
});

test("the parent's terminal gone: the branch ends on the second tick, as one snapshot may lag", async () => {
  const k = await opened();
  H.terminals.splice(0, 1);
  k.sideTick();
  assert.deepEqual(kills(), [], "one tick: not yet");
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "files" }], ["layout.hide", { id: "panel" }]]);
});

test("the tab closed, or the fork gone: the entry removed", async () => {
  let k = await opened();
  H.spaces = [{ id: "sp1", tabs: [{ id: "t2" }] }];
  k.sideTick();
  k.sideTick();
  assert.deepEqual(branches(), {});
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  resetHost({ focused: { tab: "t1", pane: "p1", terminal: "a1" }, tree: tree(), hcResult: ok(), programs: [],
    spaces: [{ id: "sp1", tabs: [{ id: "t1" }] }], terminals: [{ address: "a1", labels: {}, state: "live" }] });
  k = await opened();
  k.sideTick();
  H.terminals.pop();
  k.sideTick();
  k.sideTick();
  assert.deepEqual(branches(), {});
  assert.deepEqual(kills(), [], "nothing to kill");
});

test("a fork not in terminals() yet (the list lags behind hc run) is not a dead branch; gone after it was seen, it is", async () => {
  const k = keys();
  k.side(cx);
  await settle();
  H.tree = tree("side", false);
  H.runs.length = 0;
  for (let i = 0; i < 6; i++) k.sideTick();
  assert.deepEqual(Object.keys(branches()), ["t1"], "still starting");
  assert.deepEqual(H.runs, []);
  H.terminals.push(forkTerm());
  k.sideTick();
  H.terminals.pop();
  k.sideTick();
  k.sideTick();
  assert.deepEqual(branches(), {});
});

test("an entry whose address now holds a terminal that is not that branch: removed, never killed, since only a terminal labelled as that branch is", async () => {
  const k = await opened();
  H.terminals[1] = { address: "t51", labels: { "herdr.tab": "t1" }, foreground: { argv: ["zsh"] }, state: "live" };
  k.sideTick();
  k.sideTick();
  assert.deepEqual(branches(), {});
  assert.deepEqual(kills(), []);
  H.terminals[1].labels = { "patchbay.side": "other" };
  H.shared[SIDE] = { at: 1, branches: { t1: entry() } };
  k.side(cx);
  assert.deepEqual(kills(), []);
});

test("no liveness verdict while terminals() is empty", async () => {
  const k = await opened();
  H.terminals.length = 0;
  for (let i = 0; i < 3; i++) k.sideTick();
  assert.deepEqual(Object.keys(branches()), ["t1"]);
});

test("a labelled top-level terminal with no entry is killed on the second tick; an unlabelled one never", () => {
  H.terminals.push(forkTerm({ address: "t60" }), { address: "t61", argv: ["claude"], labels: {}, state: "live" },
    forkTerm({ address: "t62", parent: "a1" }));
  const k = keys();
  k.sideTick();
  assert.deepEqual(kills(), []);
  k.sideTick();
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t60" }]]);
});

test("while a run is in flight its new terminal is not taken for a leftover", async () => {
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  const k = keys();
  k.side(cx);
  await new Promise((r) => setTimeout(r, 0));
  H.terminals.push(forkTerm());
  k.sideTick();
  k.sideTick();
  assert.deepEqual(kills(), []);
  answer(ok());
  await settle();
  k.sideTick();
  k.sideTick();
  assert.deepEqual(kills(), []);
  assert.deepEqual(Object.keys(branches()), ["t1"]);
});

test("a labelled terminal a core restart revived as a plain claude --resume is killed once (and its entry ends)", async () => {
  const k = await opened();
  k.sideTick();
  H.terminals[1].foreground = { argv: ["claude", "--resume", "X"] };
  k.sideTick();
  k.sideTick();
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
});

test("a labelled terminal with no known foreground, or running an editor, is not killed as revived", async () => {
  const k = await opened();
  H.terminals[1].foreground = null;
  for (let i = 0; i < 3; i++) k.sideTick();
  H.terminals[1].foreground = { argv: ["vim", "a.md"] };
  for (let i = 0; i < 3; i++) k.sideTick();
  assert.deepEqual(kills(), []);
});

test("switching tabs: a tab without a branch gets the panel back; the branch's tab shows it again", async () => {
  const k = await opened();
  k.sideTick();
  assert.deepEqual(panelRuns(), []);
  H.focused = { tab: "t2", pane: "p9", terminal: "b1" };
  k.sideTick();
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "files" }], ["layout.hide", { id: "panel" }]]);
  H.tree = tree("files", true);
  H.runs.length = 0;
  k.sideTick();
  assert.deepEqual(panelRuns(), [], "once");
  H.focused = { tab: "t1", pane: null, terminal: null };
  k.sideTick();
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "side" }], ["layout.show", { id: "panel" }]]);
  H.tree = tree("side", false);
  H.runs.length = 0;
  k.side(cx);
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "files" }], ["layout.hide", { id: "panel" }]]);
});

test("switching to a tab without a branch while the panel shows something else: left alone", async () => {
  const k = await opened();
  k.sideTick();
  H.tree = tree("changes", false);
  H.focused = { tab: "t2", pane: "p9", terminal: "b1" };
  k.sideTick();
  assert.deepEqual(panelRuns(), []);
});

test("switching between two tabs with branches keeps the panel on side", async () => {
  const k = await opened();
  H.shared[SIDE].branches.t2 = entry({ addr: "t52", parentAddr: "b1" });
  H.terminals.push({ address: "b1", labels: {}, state: "live" }, forkTerm({ address: "t52" }));
  k.sideTick();
  H.focused = { tab: "t2", pane: null, terminal: null };
  k.sideTick();
  assert.deepEqual(panelRuns(), []);
});

test("a run that answers after the owner moved to another tab: the entry, no panel change; the panel shows once that tab is shown", async () => {
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  const k = keys();
  k.side(cx);
  await new Promise((r) => setTimeout(r, 0));
  H.focused = { tab: "t2", pane: "p9", terminal: "b1" };
  answer(ok());
  await settle();
  assert.deepEqual(Object.keys(branches()), ["t1"]);
  assert.deepEqual(panelRuns(), []);
  assert.equal(afters().length, 0);
  H.focused = { tab: "t1", pane: null, terminal: null };
  k.sideTick();
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "side" }], ["layout.show", { id: "panel" }]]);
});

test("a fork still starting (a shell in front) is not taken for a revived one; once it ran, a plain resume is", async () => {
  const k = await opened();
  H.terminals[1].foreground = { argv: ["/bin/zsh"] };
  for (let i = 0; i < 4; i++) k.sideTick();
  assert.deepEqual(kills(), []);
  assert.deepEqual(Object.keys(branches()), ["t1"]);
  H.terminals[1].foreground = { argv: ["claude", "--resume", "s1", "--fork-session", "--append-system-prompt", "x"] };
  k.sideTick();
  H.terminals[1].foreground = { argv: ["claude", "--resume", "X"] };
  k.sideTick();
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
});

test("a live branch with a shell in front (a tool's child) is never ended, even long after its start", async () => {
  const k = await opened();
  k.sideTick();
  H.shared[SIDE].branches.t1.startedAt = Date.now() - 31000;
  H.terminals[1].foreground = { argv: ["/bin/zsh"] };
  for (let i = 0; i < 4; i++) k.sideTick();
  assert.deepEqual(kills(), []);
  assert.deepEqual(Object.keys(branches()), ["t1"]);
  H.terminals[1].foreground = { argv: ["/usr/local/bin/claude", "--resume", "X"] };
  k.sideTick();
  assert.deepEqual(kills(), [], "one tick of a plain claude after the shell: not yet");
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]], "a plain claude resume: a core restart revived it");
});

test("a labelled leftover (no entry) with a shell in front is still killed on the second tick", () => {
  const k = keys();
  H.terminals.push(forkTerm({ foreground: { argv: ["/bin/zsh"] } }));
  k.sideTick();
  assert.deepEqual(kills(), []);
  k.sideTick();
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
});

test("a session on another machine: no run, since hc run starts on this computer and a local fork could not match its parent; no entry, a toast", async () => {
  H.spaces = [{ id: "sp2", machine: "m2", tabs: [{ id: "t1" }] }];
  H.focused = { tab: "t1", space: "sp2", pane: "p1", terminal: "a1", cwd: "/work" };
  const k = keys();
  k.side(cx);
  await settle();
  assert.deepEqual(H.hcs, []);
  assert.deepEqual(branches(), {});
  assert.deepEqual(panelRuns(), []);
  assert.equal(H.notified.length, 1);
  assert.equal(k.sideStarting?.size ?? 0, 0);
});

test("a tab change that is also a space change: the left tab's panel is not restored (patchbay-tabs owns it); a branch's tab still shows side", async () => {
  H.spaces = [{ id: "sp1", tabs: [{ id: "t1" }] }, { id: "sp2", tabs: [{ id: "t2" }, { id: "t3" }] }];
  H.focused = { tab: "t1", space: "sp1", pane: "p1", terminal: "a1", cwd: "/work" };
  const k = await opened();
  k.sideTick();
  H.focused = { tab: "t2", space: "sp2", pane: "p9", terminal: "b1" };
  k.sideTick();
  assert.deepEqual(panelRuns(), [], "no restore across spaces");
  H.tree = tree("changes", false);
  H.focused = { tab: "t1", space: "sp1", pane: null, terminal: null };
  k.sideTick();
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "side" }], ["layout.show", { id: "panel" }]]);
  H.tree = tree("side", false);
  H.runs.length = 0;
  k.side(cx);
  assert.deepEqual(panelRuns(), [["layout.select", { stack: "panel-body", child: "files" }], ["layout.hide", { id: "panel" }]]);
});

const resumeLine = (conv) => ["/bin/claude", ...agentFlags("claude", parseConfig("{}", "/h").chat), "--resume", conv, "--append-system-prompt", SIDE_PROMPT];
const argvOf = (n = 0) => H.hcs[n].slice(H.hcs[n].indexOf("--") + 1);

test("⌘. with records of the conversation: the last used one is resumed, its entry saved and cut at its cutAt", async () => {
  const k = keys([row()], doc(rec("old", { usedAt: 3 }), rec("last", { usedAt: 9, cutAt: 7, title: "Why" }), rec("other", { parent: "s9", usedAt: 99 })));
  k.side(cx);
  await settle();
  assert.deepEqual(argvOf(), resumeLine("c-last"));
  assert.ok(!H.hcs[0].includes("--fork-session"));
  assert.deepEqual(branches().t1, entry({ id: "last", conv: "c-last", title: "Why", startedAt: 7, saved: true, resumed: true,
    rows: [{ id: "last", title: "Why", usedAt: 9, busy: false }, { id: "old", title: "T old", usedAt: 3, busy: false }] }));
});

test("⌘. before the records are read does nothing", async () => {
  const k = keys();
  k.sideDoc = null;
  k.side(cx);
  k.sideNew(cx);
  await settle();
  assert.deepEqual(H.hcs, []);
});

test("hiding the panel never removes a branch the owner wrote in", async () => {
  const k = await opened();
  const e = branches().t1;
  pushAct({ tab: "t1", act: "said", id: e.id, text: "what about tests?", cut: e.startedAt + 3, conv: null });
  k.sideTick(cx);
  await settle();
  k.side(cx);
  await settle();
  assert.deepEqual(branches(), {});
  assert.deepEqual(readRecords().branches.map((b) => [b.id, b.conv]), [[e.id, e.conv]]);
  H.terminals.pop();
  k.side(cx);
  await settle();
  assert.deepEqual(argvOf(1), resumeLine(e.conv));
  assert.equal(branches().t1.id, e.id);
  assert.equal(branches().t1.startedAt, e.startedAt + 3);
});

test("⌘⇧.: the shown branch's process is killed, then a new branch is forked in the tab", async () => {
  const k = await opened();
  const was = branches().t1.id;
  H.hcResult = ok("t52");
  k.sideNew(cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  await settle();
  assert.ok(H.hcs[1].includes("--fork-session"));
  assert.equal(branches().t1.addr, "t52");
  assert.notEqual(branches().t1.id, was);
  assert.equal(branches().t1.saved, false);
});

test("⌘⇧. with no branch in the tab forks one even when the conversation has records", async () => {
  const k = keys([row()], doc(rec("r1")));
  k.sideNew(cx);
  await settle();
  assert.ok(H.hcs[0].includes("--fork-session"));
  assert.equal(branches().t1.resumed, false);
});

test("a restart that answers late: the ticks meanwhile do not hide the tab's branch", async () => {
  const k = await opened();
  k.sideTick(cx);
  let answer;
  H.hcResult = () => new Promise((r) => { answer = r; });
  k.sideNew(cx);
  await tick();
  H.terminals.pop();
  for (let i = 0; i < 4; i++) k.sideTick(cx);
  assert.equal(branches().t1.addr, null);
  assert.deepEqual(panelRuns(), []);
  answer(ok("t52"));
  await settle();
  assert.equal(branches().t1.addr, "t52");
});

test("a resumed fork not in terminals() yet is still starting, though its cut is old", async () => {
  const k = keys([row()], doc(rec("r1", { cutAt: 1 })));
  k.side(cx);
  await settle();
  for (let i = 0; i < 4; i++) k.sideTick(cx);
  assert.deepEqual(Object.keys(branches()), ["t1"]);
});

test("a start that gives no address with records for the parent: a toast and a list-only entry", async () => {
  H.hcResult = { code: 1, stdout: "", stderr: "boom" };
  const k = keys([row()], doc(rec("r1")));
  const orig = console.log;
  console.log = () => {};
  try { k.side(cx); await settle(); } finally { console.log = orig; }
  assert.equal(H.notified.length, 1);
  assert.deepEqual(branches().t1, entry({ id: null, addr: null, conv: null, startedAt: 0,
    rows: [{ id: "r1", title: "T r1", usedAt: 10, busy: false }] }));
});

test("sideTick: a list-only entry of a live parent stays; a dead branch is hidden and its record kept", async () => {
  const k = keys([row()], doc(rec("r1")));
  H.shared[SIDE] = { at: 1, branches: { t2: entry({ id: null, addr: null, parentAddr: "a2" }) } };
  H.terminals.push({ address: "a2", labels: {}, state: "live" });
  await opened(k);
  H.terminals.splice(0, 1);
  k.sideTick(cx);
  k.sideTick(cx);
  assert.deepEqual(Object.keys(branches()), ["t2"]);
  await settle();
  assert.equal(readRecords(), null, "nothing written");
  assert.deepEqual(k.sideDoc.branches.map((b) => b.id), ["r1"]);
});

test("revived after a core restart: a plain resume in front of a resumed branch ends it once it ran", async () => {
  const k = keys([row()], doc(rec("r1")));
  k.side(cx);
  await settle();
  const line = argvOf();
  H.terminals.push(forkTerm({ argv: line, foreground: { argv: line } }));
  k.sideTick(cx);
  H.terminals[1].foreground = { argv: ["claude", "--resume", "c-r1"] };
  k.sideTick(cx);
  k.sideTick(cx);
  assert.deepEqual(kills(), [["terminal.kill", { terminal: "t51" }]]);
  assert.deepEqual(branches(), {});
});
