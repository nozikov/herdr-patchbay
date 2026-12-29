import { hc } from "herdr";
import { squash, traceIn } from "../lib/arrival.js";
import { boxWords } from "../lib/sleep-rules.js";
import { screenOf } from "../io.js";
import { logOf, maybeOurs, settle } from "./sure-send.js";

async function turnOf(address) {
  try {
    const got = JSON.parse((await hc(["get", address, "--json"])).stdout);
    const state = got.status?.state ?? got.status ?? null;
    return got.state === "live" ? { turns: got.turn ?? 0, busy: typeof state === "string" && state !== "idle", silent: typeof state !== "string" } : null;
  } catch { return null; }
}

export const turnsOf = async (address) => (await turnOf(address))?.turns ?? null;

function inBox(box, typed) {
  if (box === null) return "unsure";
  const got = squash(box), want = squash(typed);
  if (got === want) return "stuck";
  return got && maybeOurs(box, got, want) ? "unsure" : "absent";
}

function byTurn(turn, turnsBefore, log) {
  if (turn === null || (turnsBefore === null && !turn.busy)) return "unsure";
  if (turn.busy || turn.turns > turnsBefore) return log.there ? "unsure" : "sent";
  return log.there || !turn.silent ? null : "unsure";
}

async function lookAtNewSession(target, out) {
  const log = await logOf(target);
  if (log.text !== null && traceIn(log.text, out.typed, out.at)) return "sent";
  if (log.there && log.text === null) return "unsure";
  const turn = byTurn(await turnOf(target.address), out.turnsBefore === undefined ? 0 : out.turnsBefore, log);
  return turn ?? inBox(boxWords(target.program?.key, await screenOf(target.address)), out.typed);
}

export const firstArrived = (target, out, cx, onLook) => settle(target, out, cx, (...at) => { onLook(); return lookAtNewSession(...at); });
