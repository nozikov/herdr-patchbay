import { notify, run, setShared, shared } from "herdr";
import { t } from "../lib/i18n.js";
import { hold } from "../lib/hold.js";
import { updateOf } from "../lib/cli-version.js";
import { UPDATE_HOLD_MS, aloneRefusal, mayUpdate, placeRefusal, sessionRefusal } from "../lib/update-rules.js";
import { markFailed, updateFailed, updateLeftOf, withoutMark } from "../lib/update-left.js";
import { isMoving, isSentTo } from "./update-hold.js";
import { moveSession, openAgain, placeFacts } from "./update-run.js";
import { shellInFront, terminalAt } from "./update-steps.js";
import { readVersions, versionsOf } from "./update-versions.js";
import { MENU_ACT } from "./shared.js";

export const RETRY_COMMAND = "patchbay.update-retry";
const PASS_HELD_MS = 540000;
const RUN = "update";

const say = (view, key, params) => t(view.config?.language, key, params);
const recordOf = (view, id) => view.store?.records?.[id];
const listedOf = (view, id) => view.listed().find((s) => s.id === id) ?? null;

function inputOf(view, id) {
  const session = view.sessions().find((s) => s.id === id) ?? null, log = view.logs.get(id);
  return { session, record: recordOf(view, id), facts: log?.read === true ? log.facts ?? null : null, versions: versionsOf(view, id),
    on: view.config.coordinator?.autoUpdate, now: Date.now() };
}

function warn(view, id, reason) {
  if (reason === "gone") return;
  const who = listedOf(view, id)?.coordinates != null ? "coordinator" : "session";
  const busy = reason === "working" ? `update.no.working.${who}` : `update.no.${reason}`;
  notify({ title: say(view, busy), body: say(view, `update.no.${reason}.body`), level: "warning" });
}

function tellLost(view, id) {
  const session = listedOf(view, id);
  if (!session || !updateFailed(recordOf(view, id))) return;
  const world = view.config.worlds.find((w) => w.id === session.coordinates);
  const title = world ? say(view, "update.failed.coordinator", { world: world.name || world.id }) : say(view, "update.failed.session", { name: session.name });
  notify({ title, body: say(view, "update.failed.body"), level: "error", action: { name: RETRY_COMMAND } });
}

function refusalNow(view, id, alone) {
  const input = inputOf(view, id);
  if (view.cleanSlates.has(input.session?.address)) return "slate";
  if (isSentTo(input.session?.address)) return "working";
  return alone ? aloneRefusal(input) : sessionRefusal(input);
}

async function tryUpdate(view, id, alone, cx) {
  const refusal = refusalNow(view, id, alone);
  if (refusal) return refusal;
  const versions = updateOf(versionsOf(view, id));
  if (!versions) return versionsOf(view, id)?.running ? "same" : "unknown";
  const facts = await placeFacts(view, inputOf(view, id).session, alone, cx);
  const no = placeRefusal(facts) ?? refusalNow(view, id, alone);
  if (no) return no;
  const { session } = inputOf(view, id);
  const { kind, reason } = await moveSession(view, session, facts, versions, cx);
  if (kind === "lost") tellLost(view, id);
  return kind === "kept" ? reason : null;
}

async function oneRun(view, body) {
  const running = hold(view, RUN, UPDATE_HOLD_MS);
  if (!running) return "another";
  try { return await body(); } finally { running.free(); }
}

function failCutShort(view) {
  const now = Date.now();
  for (const [id, record] of Object.entries(view.store.records)) {
    const left = updateLeftOf(record);
    if (!left || left.failed || now - left.at < UPDATE_HOLD_MS || view.closing?.has(id)) continue;
    view.store = markFailed(view.store, id);
    view.dirty = true;
    tellLost(view, id);
  }
}

async function reopen(view, id, cx) {
  const left = updateLeftOf(recordOf(view, id)), session = listedOf(view, id);
  if (!left?.failed || !session) return;
  const terminal = await terminalAt(left.address);
  if (shellInFront(terminal)) {
    if ((await openAgain(view, session, left, cx)).kind === "lost") tellLost(view, id);
    return;
  }
  if (!terminal?.ended) {
    if (left.tab) run("tab.select", { id: left.tab });
    if (!terminal) tellLost(view, id);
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
    for (const failed of id ? [id] : failedIds(this)) await oneRun(this, () => reopen(this, failed, cx));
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

  updateTick() {
    if (this.loaded && this.config) failCutShort(this);
  },
};

export const askRetry = () => setShared(MENU_ACT, { name: "updateRetry", at: Math.max(Date.now(), (shared(MENU_ACT)?.at ?? 0) + 1) });
