import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { shared, setShared, props, terminals, exec, home, appHome, window, settings, run, layout, openOverlay, closeOverlay, readTextFile, writeTextFile, notify, checking } from "herdr";
import { hostUi, uiOf } from "./lib.js";
import { lowStep } from "./lib/free.js";
import { t } from "./lib/i18n.js";
import { diskModel, readyOf } from "./lib/model.js";
import { anchorOf, atOver, closedJustNow, WINDOW_MARGIN } from "./lib/popup.js";
import { countText, sizeText } from "./lib/words.js";
import { Disk } from "./io/engine.js";
import { keepError } from "./io/errors.js";
import { stopArgs } from "./io/measure.js";
import { diskView, WIDTH } from "./ui/disk.js";
import { blockPx, buttonView } from "./ui/button.js";
import { ICONS } from "./ui/icons.js";

const MOD = "patchbay-disk";
const POPUP = "popup";
const UI_KEY = "patchbay.ui", BOARD_KEY = "patchbay.sessions.board";
const LOW_KEY = "patchbay.disk.low", CLOSED_KEY = "patchbay.disk.closed", LEFT_KEY = "patchbay.disk.left";
const ERRORS = "disk-errors.json";
const ASKED_FOR_MS = 60000;
const LAYOUT_BLOCK = "disk";
const LOOK_EVERY = 10 * 60000;
const BEAT_MS = 500;
const MOST_HEIGHT = 720;
const BORDER = 1;
const STATUS_ROW = 28;

const disk = new Disk();
const isDoorbell = () => Boolean(props()?.overlay) && !props()?.view;
const isPopup = () => props()?.view === POPUP;
const zoomNow = () => Number(settings()?.zoom) || 1;
const viewport = () => globalThis.window?.viewport_size?.() ?? null;
const dataPath = (name) => `${appHome()}/data/patchbay/${name}`;
const dataFile = (name) => readTextFile(dataPath(name)).catch(() => null);
const isFresh = (at) => Date.now() - at < ASKED_FOR_MS;
const rungAt = () => { const at = -Number(shared(CLOSED_KEY)); return at > 0 && isFresh(at) ? at : null; };
const leftNow = () => { const left = shared(LEFT_KEY); return left?.ids?.length && isFresh(left.at) ? left : null; };
const report = (entry) => { keepError({ at: Date.now(), by: isPopup() ? "window" : "button", ...entry }, { path: dataPath(ERRORS), read: readTextFile, write: writeTextFile }); };

async function namedWorlds() {
  try { return JSON.parse(await dataFile("config.json"))?.worlds ?? []; } catch { return []; }
}

async function names() {
  const worlds = await namedWorlds();
  return { worlds: uiOf(shared(UI_KEY)).worlds, worldNames: Object.fromEntries(worlds.map((world) => [world.id, world.name || world.id])) };
}

const hostFor = (cx) => ({
  exec, names, report, home: home(), root: `${home()}/.herdr`, tmp: "/tmp",
  sleep: (ms) => cx.sleep(ms),
  sources: async () => ({ board: shared(BOARD_KEY), store: await dataFile("sessions.json"), terminals: terminals() }),
});

const statusRowOf = (view, zoom) => (view ? { x: view.width, width: 0, y: view.height - STATUS_ROW * zoom } : null);

function findBlock(node) {
  if (!node || typeof node !== "object") return null;
  if (node.id === LAYOUT_BLOCK) return node;
  return (node.children ?? [node.root]).reduce((found, child) => found ?? findBlock(child), null);
}

function fitBlock(px) {
  const block = findBlock(layout());
  if (block && block.size?.px !== px) run("layout.resize", { id: LAYOUT_BLOCK, px });
}

function warnOf(space, lang) {
  const ready = readyOf(disk.items);
  const body = ready.n && ready.kb ? countText("low.ready", ready.n, lang, { size: sizeText(ready.kb, lang) }) : t(lang, "low.look");
  notify({ title: t(lang, "low.title", { size: sizeText(space.freeKb, lang) }), body, level: "warning", icon: `${ICONS}/disk.svg`, action: { name: "mod.open", args: { name: MOD } } });
}

export default class DiskSpace extends View {
  init(_props, cx) {
    Object.assign(this, { bounds: null, asked: null, unfolded: false, drawn: -1, worksHere: false });
    if (isPopup()) {
      cx.timer.every(BEAT_MS, (tick) => this.beat(tick));
      return;
    }
    if (isDoorbell()) this.ring();
    if (isDoorbell() || checking()) return;
    cx.spawn(async (later) => this.look(later));
    cx.timer.every(LOOK_EVERY, (tick) => { if (window()?.active) tick.spawn(async (later) => this.look(later)); });
  }

  ring() {
    setShared(CLOSED_KEY, -Date.now());
    closeOverlay(props().overlay);
  }

  answerRing(cx) {
    const at = rungAt();
    if (at) cx.timer.after(0, (later) => { if (rungAt() === at) { setShared(CLOSED_KEY, 0); this.open(later); } });
  }

  takeLeft(cx) {
    const left = leftNow();
    if (left) cx.timer.after(0, (later) => { if (leftNow()?.at === left.at) { setShared(LEFT_KEY, null); this.finish(left.ids, later); } });
  }

  finish(ids, cx) {
    disk.takeOver(ids);
    this.work(cx);
  }

  work(cx) {
    cx.spawn(async (later) => { await disk.work(hostFor(later)); await this.look(later); });
  }

  workHere(cx) {
    if (!this.worksHere) report({ what: "button", why: "nobody works for the window: the button's copy is of another build or was cut short" });
    this.worksHere = true;
    if (!disk.isOpen()) disk.open();
    cx.spawn(async (later) => disk.work(hostFor(later)));
  }

  beat(cx) {
    disk.seen();
    if (!disk.isWorked()) this.workHere(cx);
    if (this.drawn !== disk.version) cx.notify();
  }

  async look(cx) {
    const space = await disk.look(hostFor(cx));
    const { lang } = uiOf(shared(UI_KEY));
    const { low, warn } = lowStep(space, shared(LOW_KEY));
    if (warn) warnOf(space, lang);
    if (low !== Boolean(shared(LOW_KEY))) setShared(LOW_KEY, low);
    if (space) fitBlock(blockPx(space, lang));
    cx.notify();
  }

  open(cx) {
    disk.open();
    this.work(cx);
    const zoom = zoomNow(), view = viewport();
    const bounds = this.bounds ?? statusRowOf(view, zoom);
    const anchor = bounds ? anchorOf(bounds, WIDTH + 2 * BORDER, zoom, view) : null;
    const height = anchor ? Math.min(MOST_HEIGHT, Math.floor((anchor.bottom - WINDOW_MARGIN) / zoom)) : MOST_HEIGHT;
    openOverlay({ mod: MOD, kind: "popup", frame: "none", at: anchor ? atOver(anchor, height, zoom) : "pointer", width: WIDTH + 2 * BORDER, height, props: { view: POPUP, height } });
  }

  press(cx) {
    if (!closedJustNow(shared(CLOSED_KEY), Date.now())) this.open(cx);
  }

  async close() {
    if (!isPopup()) return;
    disk.closed();
    setShared(CLOSED_KEY, Date.now());
    if (this.worksHere) this.leave();
  }

  leave() {
    const { ids, note } = disk.handOver();
    if (ids.length) setShared(LEFT_KEY, { ids, at: Date.now() });
    if (note) exec("sh", stopArgs(note)).catch(() => null);
  }

  popupHandlers() {
    return {
      ask: (id, cx) => { this.asked = id; cx.notify(); },
      remove: (ids, cx) => { this.asked = null; disk.remove(ids); cx.notify(); },
      again: (cx) => { disk.again(); cx.notify(); },
      toggle: (cx) => { this.unfolded = !this.unfolded; cx.notify(); },
    };
  }

  renderPopup(tk) {
    const most = props()?.height ?? MOST_HEIGHT;
    this.drawn = disk.version;
    const model = diskModel({ items: disk.items, listed: disk.listed, space: disk.space, failed: disk.failed, open: this.unfolded, asked: this.asked });
    return v_flex().w(WIDTH + 2 * BORDER).h(most).justify_end().on_mouse_down("left", () => closeOverlay(props()?.overlay))
      .child(div().flex_none().rounded(tk.size.rBox).border_1().border_color(tk.color.line).shadow_lg().overflow_hidden().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(diskView(model, tk, tk.lang, this.popupHandlers(), { most: most - 2 * BORDER })));
  }

  render(cx) {
    const tk = uiOf(shared(UI_KEY) ?? hostUi(settings()));
    if (isPopup()) return this.renderPopup(tk);
    if (isDoorbell()) return div();
    this.answerRing(cx);
    this.takeLeft(cx);
    return buttonView(disk.space, tk, tk.lang, { anchor: (bounds) => { if (bounds) this.bounds = bounds; }, open: (cx) => this.press(cx) });
  }
}
