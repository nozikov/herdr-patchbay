import { CLEAN_FIRST_ABSENT_MAX, CLEAN_FIRST_HELD_MS, CLEAN_FIRST_MS, CLEAN_FIRST_RETRY_MS, sendBlock } from "../lib/clean-slate.js";
import { cleanSlateFirst } from "../lib/clean-slate-texts.js";
import { firstArrived, turnsOf } from "./first-arrival.js";
import { sessionOf } from "./clean-slate-guard.js";
import { shareSlates } from "./clean-slate-share.js";

function holdLonger(view, run) {
  run.slate.until = Date.now() + CLEAN_FIRST_HELD_MS;
  shareSlates(view);
  view.publish();
}

async function typeOnce(view, run, send, cx) {
  const typed = cleanSlateFirst(run.question, run.roleChanged, run.unnamed);
  const out = { typed, turnsBefore: await turnsOf(run.address), at: Date.now() };
  const sent = await send(run.address, typed);
  if (sent.ok) return "sent";
  if (!sent.late) return "refused";
  const target = { address: run.address, id: run.nextId, program: { key: run.agent } };
  return firstArrived(target, out, cx, () => holdLonger(view, run));
}

async function tryOnce(view, run, send, cx) {
  if (view.cleanSlates.get(run.address) !== run.slate) return "unsure";
  holdLonger(view, run);
  const kind = sendBlock(sessionOf(view, run.nextId));
  return kind ?? typeOnce(view, run, send, cx);
}

const LAST_WORDS = { sent: null, unsure: "firstUnsure", gone: "gone", answerFirst: "answerFirst" };

export async function deliverFirstNote(view, run, send, cx) {
  const deadline = Date.now() + CLEAN_FIRST_MS;
  for (let absent = 0; ;) {
    const end = await tryOnce(view, run, send, cx);
    if (end in LAST_WORDS) return LAST_WORDS[end];
    if (end === "absent") absent++;
    const tryAgain = end === "absent" ? absent < CLEAN_FIRST_ABSENT_MAX : Date.now() < deadline;
    if (!tryAgain) return "first";
    await cx.sleep(CLEAN_FIRST_RETRY_MS);
  }
}
