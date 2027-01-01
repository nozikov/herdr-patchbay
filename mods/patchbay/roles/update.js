import { run, setShared, shared } from "herdr";
import { hold, isHeld } from "../lib/hold.js";
import { updateOf } from "../lib/cli-version.js";
import { UPDATE_HOLD_MS, aloneRefusal, mayUpdate, placeRefusal, sessionRefusal } from "../lib/update-rules.js";
import { markAsks, updateFailed, updateLeftOf, withoutMark } from "../lib/update-left.js";
import { isMoving, isRestarting, isSentTo } from "./update-hold.js";
import { RUN, leaveLead, takeLead } from "./update-lead.js";
import { shellInFront, terminalAt } from "./update-look.js";
import { moveSession, openAgain, placeFacts } from "./update-run.js";
import { tellLost, tellOnce, warn } from "./update-tell.js";
import { readVersions, versionsOf } from "./update-versions.js";
import { holdLeft, watchLeft } from "./update-watch.js";
import { MENU_ACT } from "./shared.js";

const PASS_HELD_MS = 540000;

const recordOf = (view, id) => view.store?.records?.[id];
const listedOf = (view, id) => view.listed().find((s) => s.id === id) ?? null;

function inputOf(view, id) {
  const session = view.sessions().find((s) => s.id === id) ?? null, log = view.logs.get(id);
  return { session, record: recordOf(view, id), facts: log?.read === true ? log.facts ?? null : null, versions: versionsOf(view, id),
    on: view.config.coordinator?.autoUpdate, now: Date.now() };
}

function refusalNow(view, id, alone) {
  const input = inputOf(view, id);
  if (view.cleanSlates.has(input.session?.address)) return "slate";
  if (isSentTo(input.session?.address)) return "working";
  if (isRestarting(input.session?.address)) return "restarting";
  return alone ? aloneRefusal(input) : sessionRefusal(input);
}

function told(view, id, { kind, reason }, cx) {
  tellOnce(view, id, kind);
  if (kind === "asks" || kind === "unknown") cx.spawn((cx) => watchLeft(view, id, cx));
  return kind === "kept" ? reason : null;
}

async function tryUpdate(view, id, alone, cx) {
  const refusal = refusalNow(view, id, alone);
  if (refusal) return refusal;
  const versions = updateOf(versionsOf(view, id));
  if (!versions) return versionsOf(view, id)?.running ? "same" : "unknown";
  const facts = await placeFacts(view, inputOf(view, id).session, alone, cx);
  const no = placeRefusal(facts) ?? refusalNow(view, id, alone);
  if (no) return no;
  if (versionsOf(view, id)?.pid !== facts.pid) return "another";
  const { session } = inputOf(view, id);
  return told(view, id, await moveSession(view, session, facts, versions, cx), cx);
}

async function oneRun(view, body) {
  const running = hold(view, RUN, UPDATE_HOLD_MS);
  if (!running) return "another";
  try { return takeLead(view, RUN) ? await body() : "another"; } finally {
    leaveLead(view, RUN);
    running.free();
  }
}

const isRunHere = (view, id) => [...view.cleanSlates.values()].some((slate) => slate.id === id && Date.now() < slate.until);

function watchCutShort(view, cx) {
  if (isHeld(view, RUN)) return;
  for (const [id, record] of Object.entries(view.store.records)) {
    const left = updateLeftOf(record);
    if (!left || left.failed || isRunHere(view, id)) continue;
    holdLeft(view, id);
    cx.spawn((cx) => watchLeft(view, id, cx));
  }
}

const showTab = ({ tab }) => { if (tab) run("tab.select", { id: tab }); };

function comesBack(view, id, cx) {
  view.store = markAsks(view.store, id);
  view.dirty = true;
  cx.spawn((cx) => watchLeft(view, id, cx));
}

async function reopen(view, id, cx) {
  const left = updateLeftOf(recordOf(view, id)), session = listedOf(view, id);
  if (!left || !session) return;
  if (left.asks) { showTab(left); return; }
  if (!left.failed) return;
  const terminal = await terminalAt(left.address);
  if (shellInFront(terminal)) {
    told(view, id, await openAgain(view, session, left, cx), cx);
    return;
  }
  if (!terminal?.ended) {
    showTab(left);
    if (terminal) comesBack(view, id, cx);
    else tellLost(view, id);
    return;
  }
  view.store = withoutMark(view.store, id);
  view.dirty = true;
  await view.parkResume(id);
}

function oneOfEach(sessions, seen) {
  const agents = new Set(seen.map((s) => s.agent));
  return sessions.filter(({ agent }) => !agents.has(agent) && agents.add(agent));
}

async function retryOne(view, id, cx) {
  const refusal = await oneRun(view, () => reopen(view, id, cx));
  if (refusal === "another" && !isMoving(id) && updateFailed(recordOf(view, id))) warn(view, id, refusal);
}

const failedIds = (view) => Object.entries(view.store?.records ?? {}).filter(([, r]) => updateFailed(r)).map(([id]) => id);

export const updateMethods = {
  async updateNow(id, cx) {
    const { session } = inputOf(this, id);
    if (!mayUpdate(session) || isMoving(id)) return;
    const refusal = await oneRun(this, async () => {
      await readVersions(this, [session]);
      return tryUpdate(this, id, false, cx);
    });
    if (refusal) warn(this, id, refusal);
  },

  async updateRetry(id, cx) {
    for (const failed of id ? [id] : failedIds(this)) await retryOne(this, failed, cx);
  },

  async updatePass(cx) {
    if (!this.loaded || !this.config || !this.pidsOk) return;
    const passing = hold(this, "update pass", PASS_HELD_MS);
    if (!passing) return;
    try {
      const movable = this.sessions().filter(mayUpdate), leads = movable.filter((s) => s.coordinates != null);
      if (!movable.length) return;
      await readVersions(this, [...leads, ...oneOfEach(movable, leads)]);
      this.publish();
      for (const { id } of leads) if (refusalNow(this, id, true) === null && await oneRun(this, () => tryUpdate(this, id, true, cx)) === null) return;
    } finally { passing.free(); }
  },

  updateTick(cx) {
    if (this.loaded && this.config) watchCutShort(this, cx);
  },
};

export const askRetry = () => setShared(MENU_ACT, { name: "updateRetry", at: Math.max(Date.now(), (shared(MENU_ACT)?.at ?? 0) + 1) });
