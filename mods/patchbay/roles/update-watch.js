import { HeldSet, hold } from "../lib/hold.js";
import { forgetSleep } from "../lib/asleep-store.js";
import { knownId } from "../lib/session-id.js";
import { UPDATE_HOLD_MS, UPDATE_PHASE } from "../lib/update-rules.js";
import { markAsks, markFailed, opened, updateLeftOf, withoutMark } from "../lib/update-left.js";
import { shareSlates } from "./clean-slate-share.js";
import { lookAt } from "./update-look.js";
import { takeLead, leaveLead } from "./update-lead.js";
import { tellOnce } from "./update-tell.js";

const POLL_MS = 3000;
const LOOK_AGAIN = 7;
const NO_ANSWER_LOOKS = 20;
const NOT_CLOSED = "not closed";
const PATIENCE = new Map([[NOT_CLOSED, LOOK_AGAIN], ["shell", LOOK_AGAIN], ["ended", 1], ["unknown", NO_ANSWER_LOOKS]]);

const leftOf = (view, id) => updateLeftOf(view.store?.records?.[id]);

function change(view, store) {
  view.store = store;
  view.dirty = true;
}

export function holdLeft(view, id) {
  const left = leftOf(view, id), until = Date.now() + UPDATE_HOLD_MS;
  (view.closing ??= new HeldSet(UPDATE_HOLD_MS)).add(id);
  (view.leftSlates ??= new Map()).set(id, { id, address: left.address, at: left.at, phase: UPDATE_PHASE, to: left.to, asks: left.asks === true, until });
  shareSlates(view);
}

function letGoLeft(view, id) {
  view.closing?.delete(id);
  if (view.leftSlates?.delete(id)) shareSlates(view);
}

async function settled(view, id, store, cx) {
  change(view, store);
  letGoLeft(view, id);
  view.tick(cx);
  view.publish();
  await view.flush();
  cx.notify();
}

function nowAsks(view, id) {
  if (leftOf(view, id).asks) return;
  change(view, markAsks(view.store, id));
  view.publish();
  view.flush();
  tellOnce(view, id, "asks");
}

async function isBack(view, id, seen, cx) {
  view.needPids = true;
  const { address } = leftOf(view, id), now = knownId(view.live.find((a) => a.address === address)?.id);
  if (!now && seen.times < LOOK_AGAIN) return false;
  await settled(view, id, now && now !== id ? withoutMark(view.store, id) : opened(view.store, id), cx);
  return true;
}

async function look(view, id, seen, cx) {
  const left = leftOf(view, id), agent = view.store.records[id].asleepSnap.agent;
  const seenNow = await lookAt({ address: left.address, agent }, seen.box);
  const what = left.pid && seen.box.pid === left.pid ? NOT_CLOSED : seenNow;
  if (leftOf(view, id) !== left) return leftOf(view, id) !== null && !leftOf(view, id).failed;
  seen.times = what === seen.last ? seen.times + 1 : 1;
  seen.last = what;
  if (what === "up") return !await isBack(view, id, seen, cx);
  if (what === "asks") nowAsks(view, id);
  if (seen.times < (PATIENCE.get(what) ?? Infinity)) return true;
  if (what === NOT_CLOSED) { await settled(view, id, forgetSleep(view.store, id), cx); return false; }
  await settled(view, id, markFailed(view.store, id), cx);
  tellOnce(view, id, "lost");
  return false;
}

export async function watchLeft(view, id, cx) {
  const watching = hold(view, `update left ${id}`, UPDATE_HOLD_MS);
  if (!watching) return;
  const seen = { box: {}, times: 0, last: null };
  try {
    for (let goesOn = true; goesOn && watching.held();) {
      const left = leftOf(view, id);
      if (!left || left.failed) break;
      watching.longer(UPDATE_HOLD_MS);
      holdLeft(view, id);
      goesOn = !takeLead(view, id) || await look(view, id, seen, cx);
      if (goesOn) await cx.sleep(POLL_MS);
    }
  } finally {
    if (!leftOf(view, id) || leftOf(view, id).failed) letGoLeft(view, id);
    leaveLead(view, id);
    watching.free();
  }
}
