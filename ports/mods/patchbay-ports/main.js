import { View } from "gpui-kit";
import { shared, setShared, props, terminals, panes, spaces, exec, home, window, settings, run, layout, nextCommand, openOverlay, closeOverlay, knownAgents } from "herdr";
import { uiOf } from "./lib.js";
import { popupModel, popupHeight, anchorOf, atOver, droppedDuring, countsOf, SIZE } from "./lib/model.js";
import { withPlaces } from "./lib/term-place.js";
import { hold } from "./lib/hold.js";
import { closedJustNow } from "./lib/popup.js";
import { TABS, openRuns, viewOfTab } from "./lib/open-view.js";
import { scan, publish, stop, agentsOf, SHARED_KEY, SCAN_EVERY } from "./io.js";
import { portsView } from "./ui/ports.js";
import { buttonView } from "./ui/button.js";
import { stillView } from "./ui/signal.js";

const MOD = "patchbay-ports";
const POPUP = "popup";
const OPEN_COMMAND = "open";
const CLOSED_KEY = "patchbay.ports.closed";
const UI_KEY = "patchbay.ui";

const terminalsNow = () => withPlaces(terminals(), panes, spaces());
const tabsNow = () => shared(TABS)?.tabs ?? null;

function goToTab(tab) {
  for (const [name, args] of openRuns(layout(), viewOfTab(tabsNow(), tab), [["tab.select", { id: tab }]])) run(name, args);
}
const portsNow = () => shared(SHARED_KEY)?.ports ?? [];
const isPopup = () => props()?.view === POPUP;
const zoomNow = () => Number(settings()?.zoom) || 1;

function openPopup(anchor, height, open, agentKeys) {
  const at = anchor ? atOver(anchor, height, zoomNow()) : "pointer";
  openOverlay({ mod: MOD, kind: "popup", at, width: SIZE.width, height,
    props: { view: POPUP, ...(anchor ? { anchor } : {}), ...(open ? { open } : {}), agents: [...(agentKeys ?? [])] } });
}

const SCAN_HELD_MS = 45000;
const COMMAND_NAP_MS = 5000;

async function settledAcrossNaps(promise, cx) {
  let settled = false, wake = () => {};
  const mark = () => { settled = true; wake(); };
  promise.then(mark, mark);
  const nap = () => new Promise((resolve, reject) => {
    wake = resolve;
    cx.sleep(COMMAND_NAP_MS).then(resolve, reject);
  });
  while (!settled) await nap();
  return promise;
}

async function pollCommands(cx, onCommand) {
  for (;;) {
    const command = await settledAcrossNaps(nextCommand(), cx);
    cx.spawn(async (cx) => {
      await onCommand(command, cx);
      cx.notify();
    });
  }
}

class Ports extends View {
  init(_props, cx) {
    this.known = new Map();
    this.bounds = null;
    this.over = null;
    this.openFold = props()?.open ?? null;
    this.toggling = false;
    this.agentKeys = new Set(props()?.agents ?? []);
    this.agentNames = new Map();
    if (isPopup()) return;
    this.refresh(cx);
    cx.timer.every(SCAN_EVERY, (tick) => { if (window()?.active) this.refresh(tick); });
    cx.spawn(async (loop) => this.listen(loop));
    cx.spawn(async (later) => {
      const { keys, names } = await agentsOf(knownAgents);
      this.agentKeys = keys;
      this.agentNames = names;
      this.refresh(later);
    });
  }

  refresh(cx) {
    const scanning = hold(this, "scan", SCAN_HELD_MS);
    if (!scanning) return;
    cx.spawn(async (later) => {
      try {
        const worlds = uiOf(shared(UI_KEY)).worlds;
        const before = portsNow();
        const found = await scan({ exec, terminals: terminalsNow(), tabs: tabsNow(), worlds, home: home(),
          known: this.known, agentKeys: this.agentKeys, agentNames: this.agentNames });
        if (!scanning.held()) return;
        this.known = found.cwds;
        const stopped = droppedDuring(before, portsNow());
        publish(found.ports.filter((p) => !stopped.has(p.pid)), { shared, setShared });
      } catch {
        this.known = new Map();
      } finally {
        scanning.free();
      }
      later.notify();
    });
  }

  listen(cx) {
    return pollCommands(cx, (command) => { if (command === OPEN_COMMAND) this.open(cx); });
  }

  modelOf(open, tk) {
    return popupModel({ ports: portsNow(), tabs: tabsNow(), worlds: tk.worlds, terminals: terminalsNow(), agentKeys: this.agentKeys, open, over: this.over });
  }

  heightOf(open) {
    const tk = uiOf(shared(UI_KEY));
    return popupHeight(this.modelOf(open, tk), tk.size);
  }

  open(cx) {
    this.refresh(cx);
    openPopup(this.bounds ? anchorOf(this.bounds, SIZE.width, zoomNow(), globalThis.window?.viewport_size?.() ?? null) : null, this.heightOf(null), null, this.agentKeys);
  }

  press(cx) {
    if (!closedJustNow(shared(CLOSED_KEY), Date.now())) this.open(cx);
  }

  toggle(key, cx) {
    const { anchor, overlay } = props() ?? {};
    const open = this.openFold === key ? null : key;
    if (!anchor) {
      this.openFold = open;
      cx.notify();
      return;
    }
    if (this.toggling) return;
    this.toggling = true;
    openPopup(anchor, this.heightOf(open), open, this.agentKeys);
    closeOverlay(overlay);
  }

  async close() {
    if (isPopup() && !this.toggling) setShared(CLOSED_KEY, Date.now());
  }

  popupHandlers() {
    const overlay = props()?.overlay;
    return {
      close: () => closeOverlay(overlay),
      over: (id, cx) => { if (this.over !== id) { this.over = id; cx.notify(); } },
      toggle: (key, cx) => this.toggle(key, cx),
      open: (row, cx) => cx.open_url(`http://${row.address}`),
      copy: (row, cx) => cx.write_to_clipboard(row.address),
      stop: (row, cx) => { cx.spawn(async () => stop(row, { exec, shared, setShared })); },
      go: (owner) => { goToTab(owner.tab); closeOverlay(overlay); },
    };
  }

  render() {
    const tk = uiOf(shared(UI_KEY));
    const ports = portsNow();
    if (!isPopup()) {
      return buttonView(countsOf(ports), tk, tk.lang, { anchor: (bounds) => { if (bounds) this.bounds = bounds; }, open: (cx) => this.press(cx) });
    }
    return portsView(this.modelOf(this.openFold, tk), tk, tk.lang, this.popupHandlers());
  }
}

export default stillView(Ports);
