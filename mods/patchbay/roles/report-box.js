import { focused, shared } from "herdr";
import { isStale } from "../lib/jump.js";
import { boxWords, readsBox } from "../lib/sleep-rules.js";
import { screenOf } from "../io.js";
import { DRAFT, FREE, UNSURE, lookInBox } from "./box-look.js";
import { boxWithoutSuggestion } from "./box-probe.js";
import { ROWS } from "./shared.js";

const SAME_DRAFT_MS = 60000;

function sessionsSeen(view) {
  const published = shared(ROWS);
  const rows = isStale(published, view.keysStart) ? [] : published.rows, tab = focused()?.tab ?? null;
  const sessions = rows.map((row) => ({ ...row, shown: row.shown === true || (tab !== null && row.tab === tab) }));
  view.reportProbes ??= new Map();
  return { sessions: () => sessions, live: sessions, store: null, boxProbes: view.reportProbes };
}

async function isStandingDraft(view, { address, program }) {
  const was = view.draftsSeen?.get(address);
  return Boolean(was) && Date.now() - was.at < SAME_DRAFT_MS && boxWords(program.key, await screenOf(address)) === was.words;
}

function noteDraft(view, address, look, words) {
  view.draftsSeen ??= new Map();
  if (look === DRAFT) view.draftsSeen.set(address, { words, at: Date.now() });
  else view.draftsSeen.delete(address);
  return look;
}

export async function boxForReports(view, target, cx) {
  const { address, id } = target, agent = target.program?.key;
  if (!readsBox(agent)) return FREE;
  if (await isStandingDraft(view, target)) return DRAFT;
  const { look, words } = await lookInBox(agent, address);
  if (look !== UNSURE) return noteDraft(view, address, look, words);
  return await boxWithoutSuggestion(sessionsSeen(view), { id, address, agent }, cx) === "empty" ? FREE : UNSURE;
}
