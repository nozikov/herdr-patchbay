import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SIDE_LABEL, SIDE_PROMPT, isSide, ACT_KEEP, SIDE_AGENTS, sideAgent, newConvId, revived, plainResume, parentOf, orphans, panelOf, deadBranches, sideAddress, appendAct } from "../lib/side.js";

const fork = ["claude", "--resume", "p1", "--fork-session", "--append-system-prompt", "x"];
const plain = ["claude", "--resume", "p1"];
const wrapped = ["/bin/zsh", "-lic", '"$@"; exec "$0" -li', "/bin/zsh", ...plain];
const term = (address, argv, fg, labels = {}, parent = null) =>
  ({ address, parent, argv, foreground: { argv: fg ?? argv, pid: 1 }, labels: { "herdr.tab": "tb1", ...labels } });

test("constants", () => {
  assert.equal(SIDE_LABEL, "patchbay.side");
  assert.equal(ACT_KEEP, 10000);
});

test("isSide without a label: the fork flag in the launch argv or in the foreground argv (a Herdr-started terminal wraps the launch in a shell, a revived one may not)", () => {
  assert.equal(isSide(term("a", fork)), true);
  assert.equal(isSide(term("a", wrapped, fork)), true);
  assert.equal(isSide(term("a", fork, plain)), true);
  assert.equal(isSide(term("a", wrapped, plain)), false);
  assert.equal(isSide(null), false);
  assert.equal(isSide({}), false);
});

test("isSide: a fork or a non-empty side label", () => {
  assert.equal(isSide(term("a", plain, plain, { [SIDE_LABEL]: "p1" })), true);
  assert.equal(isSide(term("a", plain, plain, { [SIDE_LABEL]: "" })), false);
  assert.equal(isSide(term("a", plain)), false);
  assert.equal(isSide(term("a", fork)), true);
});

test("the claude fork line carries the parent, the new conversation id and the prompt", () => {
  assert.deepEqual(SIDE_AGENTS.claude.fork(["claude"], ["--x"], "p1", "c1", "hi"),
    ["claude", "--x", "--resume", "p1", "--fork-session", "--session-id", "c1", "--append-system-prompt", "hi"]);
  assert.equal(SIDE_AGENTS.claude.presetConv, true);
});

test("the claude resume line resumes the branch's own conversation", () => {
  assert.deepEqual(SIDE_AGENTS.claude.resume(["claude"], ["--x"], "c1", "hi"),
    ["claude", "--x", "--resume", "c1", "--append-system-prompt", "hi"]);
});

test("ours: a line built by the table is ours, a plain resume is not", () => {
  const { fork: f, resume, ours } = SIDE_AGENTS.claude;
  assert.equal(ours(f(["claude"], [], "p", "c", "x")), true);
  assert.equal(ours(resume(["claude"], [], "c", "x")), true);
  assert.equal(ours(["claude", "--resume", "x"]), false);
  assert.equal(sideAgent("claude"), SIDE_AGENTS.claude);
  assert.equal(sideAgent("nope"), null);
  assert.equal(sideAgent(undefined), null);
});

test("newConvId is a lower case v4 uuid and differs between calls", () => {
  const re = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  const a = newConvId();
  assert.match(a, re);
  assert.match(newConvId(), re);
  assert.notEqual(a, newConvId());
});

test("a resumed branch is not taken for one the core revived", () => {
  const lab = { "herdr.tab": "tb1", [SIDE_LABEL]: "p1" };
  const built = SIDE_AGENTS.claude.resume(["claude"], [], "c1", "hi");
  const t = (address, fg) => ({ address, labels: lab, foreground: { argv: fg } });
  const terms = [t("mine", built), t("revived", ["claude", "--resume", "x"])];
  assert.deepEqual(revived(terms).map((x) => x.address), ["revived"]);
  assert.equal(plainResume(terms[0]), false);
  assert.equal(plainResume(terms[1]), true);
});

test("plainResume: only a claude in front without the fork flag, never a shell (a shell in front of a live fork may be a tool's child)", () => {
  assert.equal(plainResume({ foreground: { argv: ["/opt/bin/claude", "--resume", "x"] } }), true);
  assert.equal(plainResume({ foreground: { argv: fork } }), false);
  assert.equal(plainResume({ foreground: { argv: ["/bin/zsh"] } }), false);
  assert.equal(plainResume({ foreground: null }), false);
});

test("revived: labelled but no longer a fork", () => {
  const terms = [
    term("a", fork, null, { [SIDE_LABEL]: "p1" }),
    term("b", plain, ["/bin/zsh"], { [SIDE_LABEL]: "p1" }),
    term("c", plain, plain, {}),
    term("d", plain, plain, { [SIDE_LABEL]: "p1" }, "a"),
  ];
  assert.deepEqual(revived(terms).map((t) => t.address), ["b"]);
});

test("revived: a core restart gives a lost side terminal a shell that resumes with plain --resume; an unknown foreground or another program (an editor Claude opened) is not one", () => {
  const lab = { "herdr.tab": "tb1", [SIDE_LABEL]: "p1" };
  const t = (address, fg) => ({ address, labels: lab, foreground: fg === undefined ? undefined : { argv: fg } });
  const terms = [t("none"), t("empty", []), t("vim", ["vim", "notes.md"]), t("zsh", ["-zsh"]), t("bash", ["/bin/bash"]),
    t("cl", ["/opt/bin/claude", "--resume", "X"]), t("fk", fork)];
  assert.deepEqual(revived(terms).map((x) => x.address), ["zsh", "bash", "cl"]);
});

test("parentOf: the session a side terminal was forked from, by its side label", () => {
  const terms = [term("a", fork, null, { [SIDE_LABEL]: "p1" }), term("b", plain)];
  assert.equal(parentOf(terms, "a"), "p1");
  assert.equal(parentOf(terms, "b"), null);
  assert.equal(parentOf(terms, "zz"), null);
});

test("orphans: labelled top-level terminals that no entry holds", () => {
  const terms = [term("a", plain), term("f1", fork, null, { [SIDE_LABEL]: "p1" }), term("f2", fork, null, { [SIDE_LABEL]: "p1" }),
    term("f3", fork, null, { [SIDE_LABEL]: "p1" }, "a"), term("f4", fork, null, { [SIDE_LABEL]: "" }), term("f5", fork)];
  assert.deepEqual(orphans(terms, { tb1: { addr: "f1" } }).map((t) => t.address), ["f2"]);
  assert.deepEqual(orphans(terms, null).map((t) => t.address), ["f1", "f2"]);
  assert.deepEqual(orphans(null, {}), []);
});

test("panelOf: the panel's hidden state and the stack's shown child", () => {
  const tree = (o, b) => ({ id: "root", children: [{ id: "panel", ...o, children: [{ id: "panel-body", ...b, children: [{ id: "files" }, { id: "side" }] }] }] });
  assert.deepEqual(panelOf(tree({ hidden: true }, { active: "side" })), { hidden: true, active: "side" });
  assert.deepEqual(panelOf(tree({}, {})), { hidden: false, active: "files" });
  assert.equal(panelOf({ id: "root", children: [] }), null);
  assert.equal(panelOf(null), null);
});

test("deadBranches: the fork gone, ended or not that branch; the parent gone or ended; the tab gone", () => {
  const live = (address, labels = {}, state = "live") => ({ address, labels, state });
  const terms = [live("p"), live("f", { [SIDE_LABEL]: "s" }), live("g", { [SIDE_LABEL]: "s" }, "exited"),
    live("h", { [SIDE_LABEL]: "other" }), live("q", {}, "exited"), live("u")];
  const b = (addr, parentAddr = "p") => ({ addr, parent: "s", parentAddr });
  const branches = { ok: b("f"), gone: b("zz"), ended: b("g"), other: b("h"), plain: b("u"), noParent: b("f", "zz"), parentEnded: b("f", "q"), closed: b("f") };
  const tabs = new Set(Object.keys(branches).filter((k) => k !== "closed"));
  assert.deepEqual(deadBranches(branches, terms, tabs), ["gone", "ended", "other", "plain", "noParent", "parentEnded", "closed"]);
  assert.deepEqual(deadBranches(branches, terms, null), ["gone", "ended", "other", "plain", "noParent", "parentEnded"], "tabs unknown: not judged");
  assert.deepEqual(deadBranches({ x: b("f") }, [], tabs), [], "no terminals known: no verdict");
});

test("deadBranches: a list-only entry (no process) goes when its tab or its parent's terminal is gone or ended", () => {
  const terms = [{ address: "p", labels: {}, state: "live" }, { address: "q", labels: {}, state: "exited" }];
  const list = (parentAddr = "p") => ({ addr: null, parent: "s", parentAddr });
  const branches = { ok: list(), noParent: list("zz"), parentEnded: list("q"), closed: list() };
  assert.deepEqual(deadBranches(branches, terms, new Set(["ok", "noParent", "parentEnded"])), ["noParent", "parentEnded", "closed"]);
  assert.deepEqual(deadBranches({ ok: list() }, terms, null), []);
});

test("sideAddress: the address in hc run --json's output", () => {
  assert.equal(sideAddress('{"address":"t51","agent":"claude","state":"live"}\n'), "t51");
  assert.equal(sideAddress("noise\n{\"address\":\"t7\"}\n"), "t7");
  assert.equal(sideAddress(""), null);
  assert.equal(sideAddress('{"address":""}'), null);
  assert.equal(sideAddress("{bad"), null);
});

test("the prompt says it is a small chat", () => {
  assert.match(SIDE_PROMPT, /small chat/);
});

test("the layout's panel stack holds the side chat block", () => {
  const layout = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
  const find = (n, id) => (n?.id === id ? n : (n?.children ?? []).map((c) => find(c, id)).find(Boolean));
  const body = find(layout, "panel-body");
  assert.equal(body.type, "stack");
  assert.equal(body.active, "files");
  assert.deepEqual(body.children.find((c) => c.id === "side"),
    { id: "side", type: "block", content: { mod: "patchbay-chat", props: { side: true } } });
});

test("a shell in front wrapping the side branch's own line is not revived", () => {
  const lab = { [SIDE_LABEL]: "p1" };
  const resumed = SIDE_AGENTS.claude.resume(["claude"], [], "c1", "hi");
  const terms = [{ address: "w", labels: lab, foreground: { argv: ["/bin/zsh", "-lic", "x", ...resumed] } }];
  assert.deepEqual(revived(terms), []);
});

test("appendAct: above the last at, old acts dropped, a missing queue is an empty one", () => {
  const now = 50000;
  const q = { acts: [{ at: 1000, act: "close" }, { at: now + 5, act: "new", tab: "t1" }] };
  const out = appendAct(q, { act: "open", tab: "t1", id: "r1" }, now);
  assert.deepEqual(out.acts.map((a) => a.act), ["new", "open"]);
  assert.equal(out.acts[1].at, now + 6);
  assert.deepEqual(appendAct(null, { act: "close", tab: "t2" }, now), { acts: [{ act: "close", tab: "t2", at: now }] });
  assert.equal(q.acts.length, 2);
});

test("appendAct pins the queue the chat's sideAct writes: the same vectors give the same queue", () => {
  const q = { acts: [{ at: 39999, act: "close", tab: "t0" }, { at: 40000, act: "new", tab: "t1" }, { at: "x", act: "bad" }, null] };
  assert.deepEqual(appendAct(q, { act: "open", tab: "t1", id: "r1" }, 50000),
    { acts: [{ at: 40000, act: "new", tab: "t1" }, { act: "open", tab: "t1", id: "r1", at: 50000 }] });
  assert.deepEqual(appendAct({ acts: [{ at: 70000, act: "new" }] }, { act: "close" }, 60000),
    { acts: [{ at: 70000, act: "new" }, { act: "close", at: 70001 }] });
});

test("Codex: the fork and resume lines from the live check, marked by patchbay_side=true, no system prompt", () => {
  const { presetConv, fork: f, resume } = SIDE_AGENTS.codex;
  assert.equal(presetConv, false);
  assert.deepEqual(f(["/bin/codex"], ["--x"], "p1", null, "prompt"), ["/bin/codex", "--x", "-c", "patchbay_side=true", "fork", "p1"]);
  assert.deepEqual(resume(["/bin/codex"], ["--x"], "c1", "prompt"), ["/bin/codex", "--x", "-c", "patchbay_side=true", "resume", "c1"]);
  assert.equal(sideAgent("codex"), SIDE_AGENTS.codex);
});

test("a labelled Codex terminal with a plain codex resume in front is revived; one built by the table is not", () => {
  const lab = { "herdr.tab": "tb1", [SIDE_LABEL]: "p1" };
  const t = (address, fg) => ({ address, labels: lab, program: { key: "codex", agent: true }, foreground: { argv: fg } });
  const terms = [t("forked", SIDE_AGENTS.codex.fork(["codex"], [], "p1", null, "")),
    t("resumed", SIDE_AGENTS.codex.resume(["/opt/bin/codex"], [], "c1", "")), t("revived", ["codex", "resume", "c1"])];
  assert.deepEqual(revived(terms).map((x) => x.address), ["revived"]);
  assert.deepEqual(terms.map(plainResume), [false, false, true]);
  assert.equal(SIDE_AGENTS.codex.ours(["codex", "resume", "c1"]), false);
});
