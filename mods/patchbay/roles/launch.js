import { focused } from "./now.js";
import { hold } from "../lib/hold.js";
import { nextTarget } from "../lib/tree.js";
import { markShown as recordShown } from "../lib/store.js";
import { startupTarget, herdrAge, launchDue, shownNow } from "../lib/startup.js";
import { leave, holdFor } from "../lib/shown.js";
import { herdrPs } from "../io.js";
import { placedTerminals } from "./placed.js";

const AGE_HELD_MS = 10000;

function askAge(view, cx) {
  if (!hold(view, "ask Herdr's age", AGE_HELD_MS)) return;
  cx.spawn(async () => {
    let age = null;
    try { age = herdrAge(await herdrPs()); } catch {}
    view.appAgeAtBoot = age === null ? null : age - (Date.now() - view.boot) / 1000;
  });
}

export const launchMethods = {
  launchTick(cx) {
    if (this.launchDone || !this.loaded || !this.config) return;
    if (this.config.startup === "nothing") { this.launchDone = true; return; }
    if (this.appAgeAtBoot === undefined) askAge(this, cx);
    const due = launchDue({ now: Date.now(), boot: this.boot, appAgeAtBoot: this.appAgeAtBoot, pidsOk: this.pidsOk,
      live: this.live.filter(a => !a.bare).map((a) => a.id), read: { has: (id) => this.logs.get(id)?.read === true } });
    if (due === "wait") return;
    this.launchDone = true;
    if (due === "go") this.startup(cx);
  },

  startup(cx) {
    const sessions = this.sessions();
    const target = startupTarget(this.config.startup, sessions, this.status(sessions), focused()?.tab ?? null, placedTerminals());
    if (target) this.open(target, cx);
  },

  markShown(cx) {
    const id = shownNow(this.live, this.shownId);
    if (!id) return;
    const now = Date.now();
    if (this.shownId) this.store = leave(this.store, this.hold ?? { id: this.shownId, openedAt: 0 }, now);
    this.hold = holdFor(id, this.sessions().find((s) => s.id === id)?.state, now);
    this.shownId = id;
    this.unfolded = [];
    this.store = recordShown(this.store, id, now);
    this.dirty = true;
    cx.spawn(async () => this.flush());
  },

  next(cx) {
    if (!this.loaded || !this.config) return;
    const sessions = this.sessions();
    const target = nextTarget(this.status(sessions), this.current(sessions, focused())?.id ?? null);
    if (target) this.open({ id: target.sessionId, tab: target.tab, state: target.state }, cx);
  },

  current(sessions, f) {
    const id = this.live.find((a) => f?.terminal && a.address === f.terminal)?.id;
    return (id && sessions.find((s) => s.id === id)) || sessions.find((s) => f?.tab && s.tab === f.tab) || null;
  },
};
