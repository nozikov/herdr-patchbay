import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { liveAgents, liveSessions, liveShells, stubFacts } from "../lib/live.js";
import { buildStatus, buildSidebar } from "../lib/tree.js";
import { boardCards } from "../lib/parked.js";
import { tabsShare } from "../lib/tabs.js";
import { sessionRows, currentRow, coldNext } from "../lib/jump.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "be", name: "backend", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), HOME);

const CODE_TAB = "t-code";
const CODE_PANE = "p-code";

const term = (address, argv0, extra = {}) => ({
  address, state: "live", parent: null,
  program: { key: argv0.split("/").pop(), agent: argv0.split("/").pop() === "claude" },
  foreground: { argv: [argv0], pid: 100 + address.length, cwd: "/wt/be/feature" },
  labels: {}, ...extra,
});

const SPACES = [{ id: "sp1", name: "be", tabs: [
  { id: "t1", name: "one", named: false },
  { id: CODE_TAB, name: "UserService", named: false },
] }];

function scenario() {
  const terms = [term("t1", "claude", { labels: { "revive.session": "s1", "herdr.space": "sp1", "herdr.tab": "t1" } })];
  const live = liveAgents(terms, { agents: [], spaces: SPACES, pids: {} });
  const sessions = liveSessions(live, { s1: { ...stubFacts(live[0]), lastAt: 5 } }, { version: 1, records: {} }, { config: CFG, exists: () => true, now: 1 });
  return { live, sessions };
}

test("a tab whose only pane is patchbay-code is not a session in Status", () => {
  const { sessions } = scenario();
  const status = buildStatus(sessions, CFG);
  for (const group of status.groups) for (const row of group.rows) assert.notEqual(row.tab, CODE_TAB);
});

test("a tab whose only pane is patchbay-code is not a session in Worlds", () => {
  const { sessions } = scenario();
  const worlds = buildSidebar(sessions, CFG, null);
  for (const world of worlds) {
    for (const project of world.projects) {
      for (const item of project.items) {
        if (item.kind === "session") assert.notEqual(item.session.tab, CODE_TAB);
      }
    }
  }
});

test("a tab whose only pane is patchbay-code is not a card in the Sessions board", () => {
  const { sessions } = scenario();
  const cards = boardCards({ version: 1, records: {} }, sessions, CFG);
  for (const card of cards) assert.notEqual(card.tab, CODE_TAB);
});

test("a tab whose only pane is patchbay-code gets no tab bar entry, so no unread signal", () => {
  const { sessions } = scenario();
  const tabs = tabsShare(sessions, CFG, () => null);
  assert.equal(Object.hasOwn(tabs, CODE_TAB), false);
});

test("a tab whose only pane is patchbay-code is never a visited session or the next waiting one", () => {
  const { live, sessions } = scenario();
  const rows = sessionRows(sessions, live, CFG);
  assert.ok(rows.every((r) => r.tab !== CODE_TAB));
  assert.equal(currentRow(rows, { tab: CODE_TAB, pane: CODE_PANE, terminal: null }), null);
  const next = coldNext(sessions, CFG, null);
  assert.ok(next === null || next.tab !== CODE_TAB);
});

test("a shell tab is kept, but a mod pane is not a shell either", () => {
  const terms = [term("t1", "/bin/zsh", { labels: { "herdr.space": "sp1", "herdr.tab": "t1" } })];
  const shells = liveShells(terms, SPACES, new Set(["claude"]));
  assert.ok(shells.every((sh) => sh.tab !== CODE_TAB));
});
