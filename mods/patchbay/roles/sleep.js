import { notify } from "herdr";
import { run, spaces } from "./now.js";
import { t } from "../lib/i18n.js";
import { fallAsleep, forgetSleep, isAsleepRecord } from "../lib/asleep-store.js";
import { withAsleep } from "../lib/asleep.js";
import { SLEEP_AT_ONCE, canSleep, dueToSleep, lastTouched, hasCompany, commandRuns, boxOf, resumeFolder, refusal, onlyBoxRefuses, mustBeSure } from "../lib/sleep-rules.js";
import { hold, HeldSet } from "../lib/hold.js";
import { launchFlagsOf } from "../lib/launch-flags.js";
import { screenOf, processList, hasChatDraft, folderExists, rightsOfProcess, sessionIdSure } from "../io.js";
import { placedTerminals } from "./placed.js";
import { waitGone } from "./finish.js";
import { boxWithoutSuggestion } from "./box-probe.js";
import { TERMINAL_KILL } from "./shared.js";

export const SLEEP_PASS_MS = 600000;
const SAVE_POLL_MS = 100;
const SAVE_WAIT_MS = 3000;
const CLOSE_WAITS = 5;
const CLOSING_HELD_MS = 180000;
const PASS_HELD_MS = SLEEP_PASS_MS - 1000;
const REFUSAL_HOLD_MS = 3600000;

const warn = (view, reason) => notify({ title: t(view.config.language, `sleep.no.${reason}`), level: "warning" });
const sessionOf = (view, id) => view.sessions().find((s) => s.id === id) ?? null;
const readyToSleep = (view, id, address, asked) => {
  const s = sessionOf(view, id);
  return canSleep(s) && s.address === address && (asked || !s.shown) ? s : null;
};

const argvAt = (address) => placedTerminals().find((x) => x.address === address)?.foreground?.argv;

const ownTabName = (s) => spaces().flatMap((x) => x.tabs ?? []).find((x) => x.id === s.tab && x.named)?.name;

async function movedOn(view, s, a) {
  if (!mustBeSure(s.agent) || (await sessionIdSure(a)) === s.id) return false;
  delete view.pids?.[a.pid];
  view.needPids = true;
  return true;
}

export async function factsOf(view, s, processes) {
  const a = view.live.find((x) => x.id === s.id);
  const folder = resumeFolder(s.agent, view.logs.get(s.id)?.path, [s.cwd, a.cwd, a.dir]);
  const [there, draft, screen, list, moved, process] = await Promise.all([folder ? folderExists(folder) : false, hasChatDraft(s.id), screenOf(s.address),
    processes ?? processList(), movedOn(view, s, a), rightsOfProcess(s.agent, s.id, a.pid)]);
  const company = view.live.filter((x) => x.id === s.id).length > 1 || hasCompany(placedTerminals(), s.address);
  return { cwd: there ? folder : null, draft, box: boxOf(s.agent, screen), commands: commandRuns(list, a.pid, s.agent), company,
    moved, sureOnly: mustBeSure(s.agent), flags: launchFlagsOf(s.agent, argvAt(s.address), screen, { ...view.logs.get(s.id)?.facts?.running, process }),
    tabName: mustBeSure(s.agent) ? ownTabName(s) : undefined };
}

export async function stored(view, cx) {
  await view.flush();
  for (let waited = 0; (view.saving || view.dirty) && waited < SAVE_WAIT_MS; waited += SAVE_POLL_MS) await cx.sleep(SAVE_POLL_MS);
  return !view.saving && !view.dirty;
}

function change(view, store) {
  view.store = store;
  view.dirty = true;
}

async function closeStored(view, s, cx) {
  if (!(await stored(view, cx))) return false;
  if (s.tab) run("tab.close", { id: s.tab, confirmed: true });
  else run(TERMINAL_KILL, { terminal: s.address });
  for (let n = 0; n < CLOSE_WAITS; n++) if (await waitGone(s, cx)) return true;
  return false;
}

async function closeKeepingRow(view, s, facts, cx) {
  view.closing.add(s.id);
  change(view, fallAsleep(view.store, s, facts, Date.now()));
  let gone = false;
  try { gone = await closeStored(view, s, cx); } finally {
    if (!gone) change(view, forgetSleep(view.store, s.id));
    view.closing.delete(s.id);
  }
  return gone;
}

function refusedBefore(view, s, now) {
  view.sleepRefused ??= new Map();
  const was = view.sleepRefused.get(s.id);
  if (!was) return false;
  if (was.touched === lastTouched(s, view.store?.records?.[s.id]) && now - was.at < REFUSAL_HOLD_MS) return true;
  view.sleepRefused.delete(s.id);
  return false;
}

function noteRefusal(view, s, reason, asked) {
  if (asked) { warn(view, reason); return; }
  view.sleepRefused ??= new Map();
  view.sleepRefused.set(s.id, { touched: lastTouched(s, view.store?.records?.[s.id]), at: Date.now() });
}

export const sleepMethods = {
  listed() {
    return withAsleep(this.sessions(), this.store, this.config);
  },

  async putToSleep(id, cx, asked = false, processes = null) {
    this.closing ??= new HeldSet(CLOSING_HELD_MS);
    const s = sessionOf(this, id);
    if (!canSleep(s) || this.closing.has(id)) return false;
    const facts = await factsOf(this, s, processes);
    if (onlyBoxRefuses(facts, asked) && readyToSleep(this, id, s.address, asked)) {
      facts.box = (await boxWithoutSuggestion(this, s, cx)) === "empty" ? "empty" : "typed";
    }
    const no = refusal(facts, asked);
    if (no) { noteRefusal(this, s, no, asked); return false; }
    const now = readyToSleep(this, id, s.address, asked);
    if (!now) return false;
    const gone = await closeKeepingRow(this, now, facts, cx);
    if (!gone && asked) warn(this, "failed");
    this.tick();
    await this.flush();
    cx.notify();
    return gone;
  },

  async sleepPass(cx) {
    if (!this.loaded || !this.config || !this.pidsOk) return;
    const passing = hold(this, "sleep pass", PASS_HELD_MS);
    if (!passing) return;
    try {
      const read = (id) => this.logs.get(id)?.read === true && Boolean(this.logs.get(id).facts);
      const now = Date.now();
      const due = dueToSleep(this.sessions(), this.store, { after: this.config.sleepAfter, read, now }).filter((s) => !refusedBefore(this, s, now));
      if (!due.length) return;
      const processes = await processList();
      let left = SLEEP_AT_ONCE;
      for (const s of due) {
        if (left === 0) return;
        if (await this.putToSleep(s.id, cx, false, processes)) left--;
      }
    } finally { passing.free(); }
  },

  isAsleep(id) {
    return isAsleepRecord(this.store?.records?.[id]);
  },
};
