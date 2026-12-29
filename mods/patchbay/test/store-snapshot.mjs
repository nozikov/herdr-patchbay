import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { parseStore, serializeStore } from "../lib/store.js";
import { mergeSessions } from "../lib/session-merge.js";
import { parseConfig } from "../lib/config.js";

export const merge = (facts, store, live, config, exists, now) => mergeSessions(facts, store, live, { config, exists, now });

export const NOW = 1_800_000_000_000;
const MIN = 60000;
const CONFIG = parseConfig(readFileSync(new URL("./fixtures/owner-config.json", import.meta.url), "utf8"), "/home/u");
const LEDGER = "/home/u/Work/Northwind/ledger-api";
const exists = (p) => p !== "/gone";
const fact = (id, o = {}) => ({ id, agent: "claude", cwd: LEDGER, branch: "ab-7-fix", title: `title ${id}`, turnState: "ended",
  pendingAsk: false, lastAssistantText: "Done.", lastAssistantAt: NOW - MIN, lastUserAt: NOW - 2 * MIN, lastAt: NOW - MIN, ...o });
const rec = (o = {}) => ({ position: "tab", archived: false, seenAt: 0, dismissedAt: 0, ...o });
const live = (o = {}) => ({ status: "idle", tab: "t1", space: "s1", ...o });

const CASES = [
  ["log-only", [fact("a1")], {}, {}],
  ["waiting", [fact("w-ask", { pendingAsk: true, askText: "Which one?" }), fact("w-perm", { pendingTool: "Bash: rm x" }),
    fact("w-sub", { lastAssistantText: "Running.\n\nReally?" })],
  {}, { "w-ask": live({ status: "blocked" }), "w-perm": live({ status: "blocked" }), "w-sub": live({ status: "working", childBlocked: true, children: [{ id: "c1" }] }) }],
  ["record-only", [], { r1: rec({ position: "asleep", name: "Kept", task: "AB-1", projectId: "ledger" }) }, {}],
  ["stale-project", [fact("s1")], { s1: rec({ projectId: "no-such" }) }, { s1: live() }],
  ["bare", [fact("b1")], { b1: rec({ statusAt: NOW - 5 * MIN, firstSeenAt: NOW - 9 * MIN, seenAt: NOW }) }, { b1: live({ bare: true, status: "done", program: "bash" }) }],
  ["fields", [fact("f1", { activity: { key: "act.read", params: { f: "x" } } })],
    { f1: rec({ view: "chat", pinnedAt: 5, archived: true, shownAt: 7, review: "gitlab:g/p!1", idea: "i-1", ideaAt: 9, name: "Own", task: "AB-2", projectId: "atlas-app" }) },
    { f1: live({ shown: true, settled: true, children: [] }) }],
  ["no-highlight", [fact("h1", { lastAssistantText: "Ready?" })], { h1: rec() }, { h1: live({ status: "done" }) }, { sidebar: { highlightUntilOpened: false } }],
  ["faded", [fact("d1", { lastAssistantAt: NOW - 20 * MIN })], { d1: rec() }, { d1: live({ status: "done" }) }, { sidebar: { highlightUntilOpened: false } }],
  ["children", [fact("k1")], { k1: rec() }, { k1: live({ status: "working", children: [{ id: "x", status: "working" }, { id: "y", status: "done" }] }) }],
  ["constructor", [fact("constructor")], { constructor: rec({ name: "C" }) }, { constructor: live() }],
  ["cwd-gone", [fact("g1", { cwd: "/gone", branch: null })], {}, {}],
  ["codex-ended", [fact("x1", { agent: "codex", turnState: "ended" })], { x1: rec() }, { x1: live({ status: "working" }) }],
];

const FULL = { version: 1, records: { a: { position: "tab", archived: true, seenAt: 1, dismissedAt: 2, name: "N", task: "T", projectId: "p", agent: "claude",
  herdrStatus: "idle", review: "gitlab:g/p!1", idea: "i-1", ideaAt: 3, view: "chat", firstSeenAt: 4, movedAt: 5, liveAt: 6, shownAt: 7, pinnedAt: 8, archivedAt: 9, statusAt: 10,
  junk: 1, position2: "x" }, b: { position: "bogus", view: "other", review: "", idea: "x".repeat(65), ideaAt: "no", seenAt: "1" }, c: 5, d: null },
ui: { collapsedWorlds: ["w", 1], collapsedProjects: [null, "p"], tab: "agents", extra: 1 } };
const BAK = { version: 1, records: { k: { position: "background" } }, ui: { tab: "status" } };
const STORE_TEXTS = [
  [JSON.stringify(FULL), null], [JSON.stringify({ ...FULL, ui: { tab: "worlds" } }), null], [JSON.stringify({ ...FULL, version: 2 }), JSON.stringify(BAK)],
  ["not json", JSON.stringify(BAK)], [null, null], ["", ""], [JSON.stringify({ ...FULL, ui: null }), null],
];

export function snapshot() {
  const merged = CASES.map(([name, facts, records, lives, over]) => {
    const config = over ? { ...CONFIG, sidebar: { ...CONFIG.sidebar, ...over.sidebar } } : CONFIG;
    return { name, sessions: JSON.stringify(merge(facts, { version: 1, records, ui: {} }, lives, config, exists, NOW)) };
  });
  merged.push({ name: "no store, no live, no now", sessions: JSON.stringify(merge([fact("n1")], null, null, CONFIG, exists, undefined)) });
  const stores = STORE_TEXTS.map(([text, bak]) => serializeStore(parseStore(text, bak)));
  return { merged, stores };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
