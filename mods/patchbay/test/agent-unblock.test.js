import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { UNBLOCK_COORDINATOR_ERROR } from "../lib/session-blocks.js";
const { SESSIONS_BOARD, PARK_REQ, BLOCKS_KNOWN } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "app", folder: "/w/app" }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", closed: false };
const HELD = { id: "s1", name: "Shelf tour", worldId: "fw", projectId: "app", address: "t5", closed: false, parked: { at: 5, reason: "Думаем" } };
let v, lifts;
const board = (cards) => { H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards }; };
const cx = { async sleep() { if (lifts && H.shared[PARK_REQ]) board([COORD, { ...HELD, parked: null }]); } };
const ask = (terminal, session = "t5") => v.unblockResult({ terminal, cwd: "/w/app", args: { session } }, cx);

beforeEach(() => {
  resetHost({ terminals: [] });
  lifts = true;
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now() });
  board([COORD, HELD]);
});

test("the coordinator lifts a block and hears of it only from the command", async () => {
  H.shared[BLOCKS_KNOWN] = { s1: { at: 5, reason: "Думаем" } };
  assert.deepEqual(await ask("t3"), { ok: true, text: 'The block on "Shelf tour" is lifted (it was: Думаем).' });
  assert.deepEqual([H.shared[PARK_REQ].id, H.shared[PARK_REQ].kind], ["s1", "unpark"]);
  assert.deepEqual(H.shared[BLOCKS_KNOWN], {});
});

test("no other session lifts a block, not even its own", async () => {
  for (const terminal of ["t5", null, "t99"]) assert.deepEqual(await ask(terminal), { ok: false, error: UNBLOCK_COORDINATOR_ERROR });
  assert.equal(H.shared[PARK_REQ], undefined);
});

test("a session that is not blocked is refused and nothing is asked of the sidebar", async () => {
  board([COORD, { ...HELD, parked: null }]);
  assert.deepEqual(await ask("t3"), { ok: false, error: '"Shelf tour" is not blocked.' });
  assert.equal(H.shared[PARK_REQ], undefined);
});

test("a block the sidebar did not lift is not reported as lifted", async () => {
  lifts = false;
  assert.deepEqual(await ask("t3"), { ok: false, error: 'Patchbay did not confirm it; check with patchbay-state whether "Shelf tour" is still blocked.' });
});
