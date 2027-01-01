import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import { emptyQueue } from "../lib/start-queue.js";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
import { toggleStar, relink, parseStore, serializeStore } from "../lib/store.js";
import { moveParked, park } from "../lib/parked-store.js";
import { fallAsleep } from "../lib/asleep-store.js";
import { asleepSessions } from "../lib/asleep.js";
import { liveSessions } from "../lib/live.js";
import { daysWithOwn, isDayKey } from "../lib/status-days.js";
import { sessionLines } from "../lib/state-lines.js";
import { blockNews, BLOCK_SETTLE_MS } from "../lib/block-news.js";
import { REPORT_OWNER_LEADS } from "../lib/coordinator-texts.js";
const { SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "backend", name: "backend", folder: "/w/backend" }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const PARENT = { id: "p1", name: "Parent", worldId: "fw", projectId: "backend", address: "t7", dir: "/w/backend" };
const MINE = { id: "s1", name: "API", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend", star: true };
const SENT = { code: 0, stdout: '{"started":true}', stderr: "" };
const BUSY = { code: 9, stdout: "", stderr: "blocked" };
const store = (over = {}) => ({ version: 1, records: { s1: { position: "tab", archived: false, seenAt: 0, dismissedAt: 0, ...over } } });
const board = (sessions) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, sessions, CFG) }; };
const flush = () => new Promise((resolve) => { setImmediate(resolve); });
const cx = { spawn(f) { f(cx); }, async sleep() {}, notify() {} };
let v;
const report = () => v.agentAnswer({ kind: "report", terminal: "t12", cwd: "/w/backend", args: { text: "Done." } }, cx);

beforeEach(() => {
  resetHost({ terminals: [{ address: "t12", state: "live" }, { address: "t3", state: "live" }], hcResult: SENT });
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  v.initAgentAsks({ spawn() {}, timer: { every() {} } }); v.queue = emptyQueue();
});

test("a press lights the star, the next one puts it out, and it is saved", () => {
  const lit = toggleStar(store(), "s1", 5);
  assert.equal(parseStore(serializeStore(lit)).records.s1.starredAt, 5);
  assert.equal(toggleStar(lit, "s1", 9).records.s1.starredAt, 0);
});

test("the star follows the session: live, asleep, blocked and closed, and under a new conversation id", () => {
  const lit = store({ starredAt: 5 });
  const [live] = liveSessions([{ address: "t1", id: "s1", agent: "claude", status: "idle", children: [], cwd: "/w/backend" }], {}, lit, { config: CFG, exists: () => true, now: 9 });
  assert.equal(live.star, true);
  const slept = fallAsleep(lit, { id: "s1", name: "API", agent: "claude", lastAt: 1 }, { cwd: "/w/backend" }, 6);
  assert.equal(asleepSessions(slept, [], CFG)[0].star, true);
  assert.equal(relink(lit, "s1", "s2").records.s2.starredAt, 5);
  const parked = park(lit, "s1", "Ждём", 7);
  assert.equal(moveParked(parked, "s1", "s2").records.s2.starredAt, 5);
  assert.equal(boardCards(parked, [], CFG)[0].star, true);
});

test("free starred sessions stand folded above the days and in no day, however old", () => {
  const now = Date.UTC(2026, 10, 11, 12);
  const rows = [{ id: "a", since: now - 1000 }, { id: "b", since: now - 2000, star: true }, { id: "c", since: now - 40 * 86400000, star: true }];
  const days = daysWithOwn(rows, now, new Set());
  assert.deepEqual(days.map((d) => [d.day, d.open, d.rows.map((r) => r.id)]), [["own", false, ["b", "c"]], ["today", true, ["a"]]]);
  assert.equal(isDayKey(days[0].key), true);
  assert.equal(daysWithOwn(rows, now, new Set([days[0].key]))[0].open, true);
  assert.equal(daysWithOwn([rows[0]], now, new Set()), null);
});

test("a report from a starred session does not go to the coordinator, and its agent is told so", async () => {
  board([COORD, MINE]);
  assert.deepEqual(await report(), { ok: true, text: REPORT_OWNER_LEADS });
  assert.deepEqual([H.hcs, v.reportsWaiting], [[], []]);
});

test("the star is about the coordinator only: an ordinary session that started this one gets its report", async () => {
  board([COORD, PARENT, { ...MINE, startedFrom: "p1" }]);
  await report();
  assert.equal(H.hcs[0][1], "t7");
});

test("a report that was waiting is withdrawn when the star lights, and does not go when it is put out", async () => {
  H.hcResult = BUSY;
  board([COORD, { ...MINE, star: false }]);
  await report();
  await flush();
  assert.equal(v.reportsWaiting.length, 1);
  H.hcResult = SENT;
  H.hcs.length = 0;
  board([COORD, MINE]);
  v.reportsTick(cx);
  board([COORD, { ...MINE, star: false }]);
  v.reportsTick(cx);
  await flush();
  assert.deepEqual([H.hcs, v.reportsWaiting], [[], []]);
});

test("a block on a starred session is not told to the coordinator, nor is its lifting", () => {
  const card = { ...MINE, parked: { at: 0, reason: "Думаем" } };
  const blocked = blockNews({}, [card], BLOCK_SETTLE_MS);
  assert.deepEqual([Object.keys(blocked.known), blocked.news], [["s1"], []]);
  const lifting = blockNews(blocked.known, [{ ...MINE, parked: null }], BLOCK_SETTLE_MS + 1);
  assert.deepEqual(blockNews(lifting.known, [{ ...MINE, parked: null }], 3 * BLOCK_SETTLE_MS), { known: {}, news: [] });
  assert.deepEqual(blockNews(lifting.known, [], 3 * BLOCK_SETTLE_MS).news, [], "a removed session keeps the star it was blocked with");
});

test("patchbay-state says the owner leads the session and no report will come", () => {
  const lines = (star) => sessionLines({ ...MINE, star, state: "idle" }, { project: null, now: 1 }).join("\n");
  assert.match(lines(true), /the owner leads this session: no report will come from it/);
  assert.doesNotMatch(lines(false), /owner leads/);
});
