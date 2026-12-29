import test from "node:test";
import assert from "node:assert/strict";
import { firstTarget, firstStep, firstArgs, firstSent, FIRST_MAX, FIRST_RETRY, FIRST_BARE } from "../lib/first-message.js";

const term = (address, tab, space, cwd, status = "idle", extra = {}) =>
  ({ address, state: "live", status, cwd, labels: { "herdr.tab": tab, "herdr.space": space }, ...extra });
const E = { at: 1000, text: "Сделай ревью MR !1260\nВетка автора уже здесь.", cwd: "/w/a", space: "s1", tab: "tb2" };
const idle = { sending: false, triedAt: 0 };

test("the target is the top-level terminal of the entry's tab", () => {
  const terms = [term("t1", "tb1", "s1", "/w/a"), term("t2", "tb2", "s1", "/w/a", null),
    term("t3", "tb2", "s1", "/w/a", "idle", { parent: "t2" })];
  assert.deepEqual(firstTarget(E, terms, [], new Set()), { address: "t2", status: null, bare: false });
});

test("without a tab: the space's new tab working in the planned folder, each entry its own terminal", () => {
  const e = { at: 1000, text: "x", cwd: "/w/a", space: "s1", before: ["tb1"] };
  const terms = [term("t1", "tb1", "s1", "/w/a"), term("t2", "tb2", "s1", "/w/b"), term("t3", "tb3", "s1", "/w/a"),
    term("t4", "tb4", "s1", "/w/a")];
  assert.equal(firstTarget(e, terms, [], new Set()).address, "t3");
  assert.equal(firstTarget(e, terms, [], new Set(["t3"])).address, "t4");
  assert.equal(firstTarget(e, terms, [], new Set(["t3", "t4"])), null);
});

test("nothing is typed until the agent is idle", () => {
  const tabs = new Set(["tb2"]);
  for (const status of [null, "blocked", "working"]) {
    assert.equal(firstStep(E, { address: "t2", status }, tabs, idle, 2000), "wait");
  }
  assert.equal(firstStep(E, null, tabs, idle, 2000), "wait");
  assert.equal(firstStep(E, { address: "t2", status: "idle" }, tabs, idle, 2000), "send");
});

test("a send on its way or just refused is not repeated at once", () => {
  const tabs = new Set(["tb2"]); const tg = { address: "t2", status: "idle" };
  assert.equal(firstStep(E, tg, tabs, { sending: true, triedAt: 0 }, 5000), "wait");
  assert.equal(firstStep(E, tg, tabs, { sending: false, triedAt: 5000 }, 5000 + FIRST_RETRY - 1), "wait");
  assert.equal(firstStep(E, tg, tabs, { sending: false, triedAt: 5000 }, 5000 + FIRST_RETRY), "send");
});

test("a closed tab drops the entry; 60 s without delivery fails it", () => {
  const tg = { address: "t2", status: "blocked" };
  assert.equal(firstStep(E, null, new Set(), idle, 2000), "drop");
  assert.equal(firstStep(E, tg, new Set(["tb2"]), idle, E.at + FIRST_MAX - 1), "wait");
  assert.equal(firstStep(E, tg, new Set(["tb2"]), idle, E.at + FIRST_MAX), "fail");
  assert.equal(firstStep(E, null, new Set(), idle, E.at + FIRST_MAX), "drop", "a closed tab never notifies");
});

test("hc's arguments and answer: started true (the turn began) or null (a program that reports no turns: typed) is sent; false is refused", () => {
  assert.deepEqual(firstArgs("t2", "-x\ny"), ["send", "t2", "--json", "--", "-x\ny"]);
  assert.equal(firstSent({ code: 0, stdout: '{"started":true,"status":"idle","turn":0}' }), true);
  assert.equal(firstSent({ code: 0, stdout: '{"started":false,"status":"idle","turn":0}' }), false);
  assert.equal(firstSent({ code: 0, stdout: '{"started":null,"status":null,"turn":0}' }), true);
  assert.equal(firstSent({ code: 1, stdout: "", stderr: "no such terminal" }), false);
  assert.equal(firstSent({ code: 0, stdout: "not json" }), false);
  assert.equal(firstSent(null), false);
});

test("a new space (no id yet): the new tab in any space, never a tab that was there", () => {
  const e = { at: 1000, text: "x", cwd: "/w/a", space: null, before: ["tb1"] };
  const terms = [term("t1", "tb1", "s1", "/w/a"), term("t5", "tb5", "s9", "/w/a")];
  assert.equal(firstTarget(e, terms, [], new Set()).address, "t5");
  assert.equal(firstTarget(e, [terms[0]], [], new Set()), null);
});

test("a send on its way past the limit waits for its answer: never a failure notice for a message that went", () => {
  const tg = { address: "t2", status: "idle" };
  assert.equal(firstStep(E, tg, new Set(["tb2"]), { sending: true, triedAt: 0 }, E.at + FIRST_MAX + 5), "wait");
});

test("an agent that reports no status to Herdr (OpenCode 1.19.5): typed once its program, not a shell, has been in front for FIRST_BARE", () => {
  const fg = (argv0) => ({ foreground: { argv: [argv0], name: argv0.split("/").pop() } });
  const bare = firstTarget(E, [term("t2", "tb2", "s1", "/w/a", null, fg("opencode"))], [], new Set());
  assert.equal(bare.bare, true);
  for (const sh of ["/bin/zsh", "-zsh", "bash"]) {
    assert.equal(firstTarget(E, [term("t2", "tb2", "s1", "/w/a", null, fg(sh))], [], new Set()).bare, false, sh);
  }
  assert.equal(firstTarget(E, [term("t2", "tb2", "s1", "/w/a", "blocked", fg("claude"))], [], new Set()).bare, false);
  const tabs = new Set(["tb2"]);
  assert.equal(firstStep(E, bare, tabs, { sending: false, triedAt: 0, bareAt: null }, 3000), "wait");
  assert.equal(firstStep(E, bare, tabs, { sending: false, triedAt: 0, bareAt: 2000 }, 2000 + FIRST_BARE - 1), "wait");
  assert.equal(firstStep(E, bare, tabs, { sending: false, triedAt: 0, bareAt: 2000 }, 2000 + FIRST_BARE), "send");
  assert.equal(firstSent({ code: 0, stdout: '{"started":null,"status":null,"turn":0}' }), true);
});

test("firstTarget: a given tab is matched alone (cwd and before not looked at); without one, any space when space is null", () => {
  const e = { ...E, cwd: "/other", before: ["tb2"] };
  assert.deepEqual(firstTarget(e, [term("t2", "tb2", "s9", "/w/a")], [], new Set()), { address: "t2", status: "idle", bare: false });
  const fresh = { at: 1000, cwd: "/w/a", space: null, before: ["tb1"] };
  const terms = [term("t1", "tb1", "s1", "/w/a"), term("t2", "tb2", "s2", "/w/b"), term("t3", "tb3", "s3", "/x", "idle", { labels: { "herdr.tab": "tb3", "revive.cwd": "/w/a" } })];
  assert.equal(firstTarget(fresh, terms, [], new Set()).address, "t3", "revive.cwd before the terminal's cwd");
  assert.equal(firstTarget({ ...fresh, space: "s2" }, terms, [], new Set()), null);
  assert.equal(firstTarget(fresh, [term("t4", null, "s1", "/w/a")], [], new Set()), null, "no tab, no target");
  assert.equal(firstTarget(E, [term("t5", "tb2", "s1", "/w/a", "idle", { state: "dead" })], [], new Set()), null);
  assert.deepEqual(firstTarget(fresh, [term("t6", "tb6", "s1", "/c", null, { foreground: { cwd: "/w/a", name: "-zsh" } })], [], new Set()),
    { address: "t6", status: null, bare: false });
});
