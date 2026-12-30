import { View, div } from "gpui-kit";
import { props, shared, setShared, closeOverlay, openOverlay, run, agents, settings, layout } from "herdr";
import { uiOf } from "./lib.js";
import { noticeOf, admit, expire, without, stretch, saidNow, unanswered, stackAt, DEFAULT_KEEP } from "./lib/notices.js";
import { TABS, openRuns, viewOfTab } from "./lib/open-view.js";
import { toastStack } from "./ui/toast.js";
import { stillView } from "./ui/signal.js";

const MOD = "patchbay-notices";
const STACK_VIEW = "stack";
const LIVE_KEY = "patchbay.notices.live";
const UI_KEY = "patchbay.ui";
const TICK = 500;
const AFTER_HOVER = 3000;
const TOLD_KEPT = 100;
const MARK = `${Date.now()}-${Math.random()}`;
let filed = 0;

const zoomNow = () => Number(settings()?.zoom) || 1;
const prefs = () => ({ keep: DEFAULT_KEEP, merge: true, ...(shared(UI_KEY)?.notices ?? {}) });
const liveNow = () => {
  const live = shared(LIVE_KEY);
  return live?.mark === MARK ? { stack: live.stack ?? null, list: Array.isArray(live.list) ? live.list : [], told: live.told ?? [] } : { stack: null, list: [], told: [] };
};
const writeLive = (live) => setShared(LIVE_KEY, { mark: MARK, stack: live.stack, list: live.list, told: live.told });
const viewport = () => globalThis.window?.viewport_size?.() ?? null;

function openStack() {
  const vp = viewport();
  return openOverlay({ mod: MOD, kind: "window", frame: "none", at: vp ? stackAt(vp, zoomNow()) : undefined, props: { view: STACK_VIEW } });
}

export function receive(p, now = Date.now()) {
  const { keep, merge } = prefs();
  const n = noticeOf(p, { agents: agents(), tabs: shared(TABS)?.tabs ?? {}, now, keep, id: `${MARK}-${++filed}` });
  const { list, told } = liveNow();
  if (n.asked && told.includes(n.asked)) return;
  settle(admit(expire(list, now), n, merge), n.asked ? [...told, n.asked].slice(-TOLD_KEPT) : told);
}

function go(n) {
  if (!n.action) return;
  const view = viewOfTab(shared(TABS)?.tabs, n.tab);
  for (const [name, args] of openRuns(layout(), view, [[n.action.name, n.action.args]])) run(name, args);
}

function stackFor(list, live) {
  if (!list.length) return null;
  return list.length < live.list.length || !live.stack ? openStack() : live.stack;
}

function settle(list, told = liveNow().told) {
  const live = liveNow();
  if (live.stack && list.length < live.list.length) closeOverlay(live.stack);
  writeLive({ stack: stackFor(list, live), list, told });
}

class Notices extends View {
  init(_props, cx) {
    this.view = props()?.view ?? null;
    this.hovered = false;
    this.copied = null;
    if (this.view === STACK_VIEW) cx.timer.every(TICK, (tick) => this.tick(tick));
    else if (!this.view) this.take();
  }

  async close() {
    const live = liveNow();
    if (this.view === STACK_VIEW && live.stack && live.stack === props()?.overlay) writeLive({ ...live, stack: null });
  }

  take() {
    const p = props() ?? {};
    try {
      receive(p);
    } finally {
      if (p.overlay) closeOverlay(p.overlay);
    }
  }

  tick() {
    if (this.hovered) return;
    const { list } = liveNow();
    const left = unanswered(expire(list, Date.now()), agents(), Date.now(), shared(TABS)?.tabs);
    if (left.length !== list.length) settle(left);
  }

  hover(on) {
    if (this.hovered === on) return;
    this.hovered = on;
    if (!on) settle(stretch(liveNow().list, Date.now(), AFTER_HOVER));
  }

  stackHandlers() {
    return {
      go: (n) => { go(n); settle(without(liveNow().list, n.id)); },
      close: (n, cx) => { cx.stop_propagation(); settle(without(liveNow().list, n.id)); },
      closeAll: () => settle([]),
      hover: (on) => this.hover(on),
      copy: (n, cx) => { cx.stop_propagation(); cx.write_to_clipboard(`hc machine login ${n.login}`); this.copied = n.id; cx.notify(); },
      copied: (n) => this.copied === n.id,
    };
  }

  render() {
    const tk = uiOf(shared(UI_KEY));
    if (this.view === STACK_VIEW) {
      const tabs = shared(TABS)?.tabs ?? {};
      return toastStack(liveNow().list.map((n) => ({ ...n, said: saidNow(n, tabs) })), tk, tk.lang, this.stackHandlers());
    }
    return div();
  }
}

export default stillView(Notices);
