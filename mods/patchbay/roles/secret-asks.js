import { props, setShared, shared, closeOverlay, openOverlay, notify, watchFolder, settings } from "herdr";
import { terminals } from "./now.js";
import { askSession, askModel, askNotice, waitingAsks, MAX_ASK_WINDOWS, CLOSED_MEMORY } from "../lib/secret-asks.js";
import { t } from "../lib/i18n.js";
import { secretAskView } from "../ui/secret-ask.js";
import { isDark } from "../lib/tokens.js";
import { listAsks, hasIssuer, answerAsk, askPending, askDir, loadConfig } from "../io.js";
import { tok, SECRET_ASK_WIDTH, SECRET_ASK_CLOSED } from "./shared.js";

export const ASKS_POLL_MS = 10000;
export const QUIET_POLL_SKIPS_ONE_TICK_MS = 15000;
const WATCH_RETRY_MS = 5000;
const ABANDONED_RUN_MS = 30000;
const CLOSED_TICK_MS = 300;

const reason = (e) => e?.message ?? e;

async function watchAsks(view, cx) {
  for (;;) {
    try { await watchFolder(askDir()); } catch (e) {
      console.log(`patchbay: secret asks: watching the folder failed: ${reason(e)}`);
      await cx.sleep(WATCH_RETRY_MS);
    }
    await cx.sleep(0);
    cx.spawn(async () => { await view.scanAsks(); });
  }
}

export const secretAsksMethods = {
  initSecretAsks(cx) {
    this.secretWatching = false;
    this.secretReported = false;
    this.secretClosedAt = shared(SECRET_ASK_CLOSED)?.at ?? 0;
    this.secretCx = cx;
    this.secretTick = null;
    this.secretReady();
    cx.timer.every(ASKS_POLL_MS, (cx) => cx.spawn(async (cx) => this.pollAsks(cx)));
    return cx.spawn(async (cx) => this.pollAsks(cx));
  },

  secretReady() {
    this.secretOpen ??= new Map();
    this.secretDismissed ??= new Set();
    this.secretOpenedAt ??= new Map();
  },

  secretTickWhileOpen() {
    const open = this.secretOpen.size > 0;
    if (open && !this.secretTick && this.secretCx) this.secretTick = this.secretCx.timer.every(CLOSED_TICK_MS, (cx) => this.secretClosedTick(cx)) ?? true;
    if (!open && this.secretTick) {
      if (typeof this.secretTick.cancel === "function") this.secretTick.cancel();
      this.secretTick = null;
    }
  },

  secretClosedTick(cx) {
    if (this.secretWatching !== true) return;
    const at = shared(SECRET_ASK_CLOSED)?.at ?? 0;
    if (at === this.secretClosedAt) return;
    this.secretClosedAt = at;
    cx.spawn(async () => this.scanAsks());
  },

  async pollAsks(cx) {
    if (this.secretWatching === false) {
      this.secretWatching = "checking";
      if (!(await hasIssuer())) { this.secretWatching = false; return; }
      this.secretWatching = true;
      cx.spawn(async (cx) => watchAsks(this, cx));
    }
    if (this.secretWatching === true && this.asksPollDue(Date.now())) await this.scanAsks();
  },

  asksPollDue(now) {
    this.secretReady();
    return this.secretOpen.size > 0 || now - (this.secretRunAt ?? 0) >= QUIET_POLL_SKIPS_ONE_TICK_MS;
  },

  scanAsks() {
    this.secretReady();
    const age = Date.now() - (this.secretRunAt ?? 0);
    if (this.secretRun && age < ABANDONED_RUN_MS) { this.secretAgain = true; return this.secretRun; }
    if (this.secretRun) console.log(`patchbay: secret asks: scan abandoned after ${Math.round(age / 1000)} s`);
    const run = this.scanRun().finally(() => { if (this.secretRun === run) this.secretRun = null; });
    this.secretRun = run;
    return run;
  },

  async scanRun() {
    do {
      this.secretRunAt = Date.now();
      this.secretAgain = false;
      try {
        await this.readAsks();
        this.secretReported = false;
      } catch (e) {
        if (!this.secretReported) console.log(`patchbay: secret asks: ${reason(e)}`);
        this.secretReported = true;
      }
    } while (this.secretAgain);
  },

  async readAsks() {
    const asks = await listAsks();
    const present = new Set(asks.map((a) => a.id));
    const closed = this.secretOpen.size ? shared(SECRET_ASK_CLOSED)?.asks ?? [] : [];
    for (const [id, overlay] of this.secretOpen) {
      if (closed.some((d) => d.id === id && d.at >= (this.secretOpenedAt.get(id) ?? 0))) this.secretDismissed.add(id);
      if (present.has(id) && !this.secretDismissed.has(id)) continue;
      this.secretOpen.delete(id);
      if (overlay && !this.secretDismissed.has(id)) closeOverlay(overlay);
    }
    this.secretDismissed = new Set([...this.secretDismissed].filter((id) => present.has(id)));
    for (const ask of waitingAsks(asks, this.secretOpen, this.secretDismissed)) {
      if (this.secretOpen.size >= MAX_ASK_WINDOWS) break;
      this.secretOpen.set(ask.id, null);
      this.secretOpenedAt.set(ask.id, Date.now());
      this.secretOpen.set(ask.id, await this.openAsk(ask));
    }
    this.secretTickWhileOpen();
  },

  async openAsk(ask) {
    const config = this.config ?? await loadConfig();
    const tr = (key) => t(config.language, key);
    const row = this.snapshot().find((x) => x.address === askSession(ask, terminals())?.address);
    const session = row ? { name: row.tabName ?? row.spaceName ?? null, state: row.status, program: row.program ?? null } : null;
    const model = askModel(ask, { session, config }, tr);
    const overlay = openOverlay({ mod: "patchbay", kind: "window", key: `secret-ask-${ask.id}`, width: SECRET_ASK_WIDTH,
      props: { role: "secretAsk", ask: model, lang: config.language, dark: isDark(config.theme, settings()?.dark), density: config.density } });
    notify({ title: tr("secret.ask.title"), body: askNotice(model), level: "warning" });
    return overlay;
  },

  initSecretAsk(cx) {
    const p = props() ?? {};
    this.sa = { ask: p.ask ?? null, lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, handle: cx.focus_handle(), busy: false, failed: false,
      answeredElsewhere: false, closed: false, released: false };
  },

  secretNoteClosed() {
    if (this.sa.closed) return;
    this.sa.closed = true;
    this.secretRelease();
  },

  secretRelease() {
    if (this.sa.released) return;
    this.sa.released = true;
    const before = shared(SECRET_ASK_CLOSED)?.asks ?? [];
    const now = Date.now();
    setShared(SECRET_ASK_CLOSED, { at: now, asks: [...before, { id: this.sa.ask?.id, at: now }].filter((d) => d.id).slice(-CLOSED_MEMORY) });
  },

  secretClose() {
    if (this.sa.closed) return;
    this.secretNoteClosed();
    closeOverlay(props().overlay);
  },

  async secretAnswer(choice, cx) {
    const sa = this.sa;
    if (sa.busy || !sa.ask) return;
    sa.busy = true;
    sa.failed = false;
    cx.notify();
    const r = await answerAsk(sa.ask.id, choice);
    if (sa.closed) return;
    if (r.answered) {
      sa.answeredElsewhere = true;
      this.secretRelease();
      cx.notify();
      return;
    }
    if (r.ok || !(await askPending(sa.ask.id))) { this.secretClose(); return; }
    sa.busy = false;
    sa.failed = true;
    cx.notify();
  },

  secretKeys(e, cx) {
    if (e.keystroke === "escape") { this.secretClose(); cx.stop_propagation(); }
    else if (e.keystroke === "enter") { cx.spawn(async () => this.secretAnswer("once", cx)); cx.stop_propagation(); }
  },

  renderSecretAsk() {
    const sa = this.sa;
    const act = (choice) => (cx) => cx.spawn(async () => this.secretAnswer(choice, cx));
    return secretAskView({ ...sa.ask, busy: sa.busy, failed: sa.failed, answeredElsewhere: sa.answeredElsewhere, handle: sa.handle }, tok(sa.dark, sa.density), sa.lang,
      { no: act("no"), always: act("always"), once: act("once"), close: () => this.secretClose(), keys: (e, cx) => this.secretKeys(e, cx) });
  },
};
