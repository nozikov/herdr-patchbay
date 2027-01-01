import { focused, shared } from "herdr";
import { isStale } from "../lib/jump.js";
import { boxWords, isLocal, readsBox } from "../lib/sleep-rules.js";
import { screenOf } from "../io.js";
import { FREE, UNSEEN, UNSURE, lookInBox } from "./box-look.js";
import { askWithKey } from "./box-probe.js";
import { ROWS } from "./shared.js";

const SAME_WORDS_MS = 60000;

function sessionsSeen(view) {
  const published = shared(ROWS);
  const rows = isStale(published, view.keysStart) ? [] : published.rows, tab = focused()?.tab ?? null;
  const sessions = rows.map((row) => ({ ...row, shown: row.shown === true || (tab !== null && row.tab === tab) }));
  view.reportProbes ??= new Map();
  return { sessions: () => sessions, live: sessions, store: null, boxProbes: view.reportProbes };
}

function sameAsBefore(view, address, words) {
  const was = view.boxesSeen?.get(address);
  return was && was.words === words && Date.now() - was.at < SAME_WORDS_MS ? was.look : null;
}

function noteWords(view, address, { look, words }) {
  view.boxesSeen ??= new Map();
  if (look === FREE || look === UNSEEN) view.boxesSeen.delete(address);
  else view.boxesSeen.set(address, { look, words, at: Date.now() });
  return look;
}

export async function boxForReports(view, target, cx, asksAgain = false) {
  const { address, id } = target, agent = target.program?.key;
  if (!readsBox(agent)) return FREE;
  const screen = await screenOf(address), words = boxWords(agent, screen);
  if (words === null) return UNSEEN;
  if (!words || !isLocal(address)) return FREE;
  const known = sameAsBefore(view, address, words);
  if (known) return known;
  const seen = await lookInBox(agent, address, screen);
  if (seen.look === UNSURE && await askWithKey(sessionsSeen(view), { id, address, agent, asksAgain }, words, cx) === "empty") return FREE;
  return noteWords(view, address, seen);
}
