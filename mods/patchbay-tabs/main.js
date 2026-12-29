import { View, div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, openOverlay, closeOverlay, window, shared, setShared, layout, settings, focused, props, hc } from "herdr";
import { uiOf, stateOfTab, barTabs, tabsOverflow, clampOffset, revealOffset, hiddenTabs, wheelStep, tabPlaces, tabName, tabEntries, findNode, placeAfterClose, barMemory } from "./lib.js";
import { signal, icon, glyphOf, stillView } from "./signal.js";
import { tabListView, LIST, listHeight } from "./list.js";
import { tipView } from "./stripe.js";
import { TIP_LIFE } from "./stripe-tip.js";
import { WINDOW_WIDTH, noteSize, publishWidth } from "./width.js";
import { showTab } from "./show-tab.js";
import { SHEET_TAB_HEIGHT, sheetTab } from "./tab-look.js";
import { PANEL_NODE, PANEL_STACK, STRIPE_NODE, TASKS_HELLO, showPanel, hidePanel, panelOpen, panelsOf, togglePanel, renderStatus, renderStripe, showsMachines, machinesClosed, renderMachines } from "./edges.js";

const BUTTON_HEIGHT = 24;
const FOLDER_LABEL_MAX = 160;
const LANDING_WAIT = 1000;
const BAR_PAD = 4;
const TRAFFIC_LIGHTS_PAD = 64;

function folderLabel(v) {
  const { tk, c, bar } = v;
  return bar.place && h_flex().id("tabs-where").h(BUTTON_HEIGHT).px(8).mr(4).gap(4).flex_none().items_center().rounded(tk.size.r)
    .bg(c.raise).text_size(12).font_weight(500).text_color(c.fg2)
    .child(icon(bar.place.wt ? "branch" : "folder", c.fg3, tk))
    .child(div().max_w(FOLDER_LABEL_MAX).truncate().child(bar.place.label));
}

const CODE_TABS = "patchbay.code.tabs";

function fileOfTab(v, tab) {
  const pane = v.allPanes.find(p => p.tab === tab.id && p.mod);
  const tabs = shared(CODE_TABS);
  return pane && tabs && Object.hasOwn(tabs, pane.pane) ? tabs[pane.pane] : null;
}

function tabLook(v, tab) {
  const file = fileOfTab(v, tab);
  if (file) return { entry: null, name: file.name, state: "idle", glyph: null, file };
  const entry = Object.hasOwn(v.names, tab.id) ? v.names[tab.id] : null;
  const program = v.allPanes.find(p => p.tab === tab.id && p.program?.agent)?.program ?? v.allPanes.find(p => p.tab === tab.id)?.program;
  const glyph = entry?.glyph ?? (program?.agent ? glyphOf(program) : null);
  return { entry, name: tabName(tab, entry, program, v.text), state: stateOfTab(tab, entry), glyph };
}

function tabBody(v, tab, look) {
  const { tk, c } = v;
  return h_flex().flex_1().min_h(0).pl(8).pr(tab.active ? 4 : 12).gap(8).items_center()
    .child(look.file ? svg(look.file.icon).size(tk.size.glyph).flex_none().text_color(c[look.file.tone] ?? c.fg2) : signal(look.state, tk, look.glyph, tab.id))
    .child(div().max_w(170).truncate().child(look.name))
    .when(tab.active, el => el.child(div().id(`close-${tab.id}`).size(tk.size.icon).flex_none().flex().items_center()
      .justify_center().rounded(tk.size.r).hover(s => s.bg(c.raise))
      .on_mouse_down("left", v.stop).on_click((_e, cx) => { cx.stop_propagation(); v.settle(tab.id); })
      .child(icon("x", c.fg3, tk))));
}

function dropOn(v, from, i, tab, home) {
  if (from !== null && from !== i) {
    const dragged = v.bar.tabs[from];
    const index = spaces().find(s => s.id === home)?.tabs.findIndex(x => x.id === tab.id) ?? -1;
    if (dragged && dragged.space === home && index >= 0) run("tab.move", { id: dragged.tab.id, index: index + 1 });
  } else showTab(tab.id);
}

function tabItem(v, { tab: its, space: home }, i) {
  const { c, view } = v;
  const tab = { ...its, active: its.id === v.bar.current };
  const look = tabLook(v, tab);
  const el = h_flex().id(`tab-${tab.id}`).flex_none().text_size(13)
    .text_color(tab.active ? c.fg : c.fg2).when(tab.active, x => x.font_weight(500))
    .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); view.pressed = i; if (e.click_count === 2) run("tab.rename", { id: tab.id }); })
    .on_mouse_up("left", () => {
      const from = view.pressed; view.pressed = null;
      dropOn(v, from, i, tab, home);
    })
    .on_size_change(({ width }, cx) => view.noteTab(tab.id, width, cx))
    .on_mouse_down("middle", v.stop)
    .on_mouse_up("middle", (_e, cx) => { cx.stop_propagation(); v.settle(tab.id); })
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: home } } }); });
  return sheetTab(v, tab, el, tabBody(v, tab, look));
}

function barButton(v, id, label, action) {
  const { tk, c } = v;
  return div().id(id).size(BUTTON_HEIGHT).flex_none().flex().items_center().justify_center()
    .rounded(tk.size.r).text_color(c.fg2).hover(s => s.bg(c.raise).text_color(c.fg))
    .on_mouse_down("left", v.stop).on_click(action).child(label);
}

function panelButton(v, id, label, iconPath) {
  const { tk, c, panel, body } = v;
  const on = panelOpen(panel, body, id);
  return h_flex().id(`panel-${id}`).h(BUTTON_HEIGHT).px(8).gap(4).flex_none().items_center().rounded(tk.size.r)
    .text_size(12).font_weight(500).bg(on ? c.sel : c.side).text_color(on ? c.fg : c.fg2)
    .hover(s => s.bg(on ? c.sel : c.raise)).on_mouse_down("left", v.stop)
    .on_click(() => togglePanel(panel, body, id)).child(svg(iconPath).size(tk.size.icon)).child(label);
}

function windowButtons(v, el, w) {
  const { tk, c } = v;
  const win = w.platform === "windows";
  return el.child(barButton(v, "minimize", win ? svg("mods/patchbay-tabs/win-min.svg").size(16) : "−", () => run("window.minimize")))
    .child(barButton(v, "maximize", win ? svg(`mods/patchbay-tabs/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
    .child(barButton(v, "close-window", win ? svg("mods/patchbay-tabs/win-close.svg").size(16) : icon("x", c.fg2, tk), () => run("window.close")));
}

function lightsPadding(w, root, sidebar) {
  if (!(w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights)) return BAR_PAD;
  return Math.max(BAR_PAD, (root.traffic_lights[0] + TRAFFIC_LIGHTS_PAD) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0));
}

function closeTipLater(cx) {
  if (props()?.tip) cx.timer.after(TIP_LIFE, () => closeOverlay(props().overlay));
}

class Tabs extends View {
  init(_props, cx) {
    this.start = Date.now();
    this.widths = {};
    this.strip = 0;
    this.revealed = null;
    this.offset = 0;
    if (props()?.stripe) setShared(TASKS_HELLO, { at: this.start });
    closeTipLater(cx);
    if (props()?.list || props()?.stripe || props()?.tip || props()?.status) return;
    if (showsMachines()) { this.loadMachines(cx); return; }
    this.pressed = null;
    this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}");
    this.measured = null;
    this.sentWidth = shared(WINDOW_WIDTH)?.width ?? null;
    this.barCx = cx;
  }

  publishWidth() { publishWidth(this); }

  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space && this.restorePanel(space, now, enabled)) return;
    this.recordPanel(space, now);
  }

  restorePanel(space, now, enabled) {
    const first = this.space === undefined;
    this.space = space.id; this.pending = null;
    if (shared("patchbay.side")?.branches?.[focused()?.tab]) { this.pending = { want: "side", until: Date.now() + LANDING_WAIT }; return true; }
    if (first && !(space.id in this.panels)) return false;
    const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
    if (want === now) return false;
    this.pending = { want, until: Date.now() + LANDING_WAIT };
    if (want) showPanel(want);
    else hidePanel();
    return true;
  }

  recordPanel(space, now) {
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (now === "side" || this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  noteTab(id, width, cx) {
    if (this.widths[id] === width) return;
    this.widths[id] = width;
    cx.notify();
  }

  noteStrip(width, cx) {
    if (this.strip === width) return;
    this.strip = width;
    cx.notify();
  }

  scrollTo(ids, offset, cx) {
    const next = clampOffset(ids, this.widths, this.strip, offset);
    if (next === this.offset) return;
    this.offset = next;
    cx?.notify();
  }

  reveal(bar, ids) {
    if (bar.current === this.revealed || this.strip <= 0 || this.widths[bar.current] === undefined) return;
    this.revealed = bar.current;
    this.offset = revealOffset(ids, this.widths, this.strip, this.offset, bar.current);
  }

  tabStrip(v, ids) {
    const shift = this.offset / settings().zoom;
    return div().id("tab-scroll").flex_1().min_w(0).h_full().relative().overflow_hidden()
      .on_size_change(({ width }, cx) => this.noteStrip(width, cx))
      .on_scroll_wheel((e, cx) => this.scrollTo(ids, this.offset + wheelStep(e.delta), cx))
      .child(h_flex().id("tab-row").absolute().top(0).left(-shift).h_full().items_stretch()
        .children(v.bar.tabs.map((x, i) => tabItem(v, x, i))));
  }

  noteSize(width) { noteSize(this, width); }

  listRows(v) {
    const hidden = props()?.hidden;
    const shown = Array.isArray(hidden) ? v.bar.tabs.filter(({ tab }) => hidden.includes(tab.id)) : v.bar.tabs;
    return shown.map(({ tab }) => {
      const look = tabLook(v, tab);
      return { id: tab.id, name: look.name, state: look.state, glyph: look.glyph, current: tab.id === v.bar.current };
    });
  }

  renderList(v) {
    const overlay = props()?.overlay;
    const rows = this.listRows(v);
    const list = { ...v, at: this.at ?? null,
      over: (id, cx) => { if (this.at !== id) { this.at = id; cx.notify(); } },
      pick: (id) => { showTab(id); closeOverlay(overlay); },
      close: (id, cx) => {
        v.settle(id);
        if (rows.length > 1) cx.notify();
        else closeOverlay(overlay);
      } };
    return tabListView(list, rows);
  }

  openList(v, ids) {
    const hidden = hiddenTabs(ids, this.widths, this.strip, this.offset);
    openOverlay({ mod: "patchbay-tabs", kind: "popup", at: "pointer", width: LIST.width, height: listHeight(hidden.length, v.tk.size.row),
      props: { list: true, hidden } });
  }

  loadMachines(cx) {
    cx.spawn(async (acx) => {
      const listed = await hc(["machine", "ls", "--json"]);
      if (listed?.code !== 0) return;
      this.core = (JSON.parse(listed.stdout).machines ?? []).filter((m) => !m.temporary);
      acx.notify();
    });
  }

  close() {
    if (showsMachines()) machinesClosed();
  }

  stayInPlace(bar) {
    const back = placeAfterClose(this.lastBar, bar, spaces());
    this.lastBar = back ? null : barMemory(bar);
    if (back) showTab(back);
  }

  render() {
    const tk = uiOf(shared("patchbay.ui"));
    if (showsMachines()) return renderMachines(this, tk);
    const c = tk.color;
    const names = tabEntries(shared("patchbay.tabs"), this.start);
    const space = spaces().find(p => p.active);
    const bar = barTabs(spaces(), tabPlaces(shared("patchbay.tabs"), this.start));
    const root = layout(), w = window();
    const panel = findNode(root, PANEL_NODE), body = findNode(root, PANEL_STACK);
    const enabled = panelsOf(root);
    const v = { tk, c, text: tk.text, names, bar, allPanes: panes(), panel, body, view: this,
      stop: (_e, cx) => cx.stop_propagation(), settle: (id) => run("tab.settle", { id }) };
    if (props()?.list) return this.renderList(v);
    if (props()?.stripe) return renderStripe(this, v, root);
    if (props()?.tip) return tipView(v, props().tip, props().key);
    if (props()?.status) return renderStatus(v, space);
    const striped = Boolean(findNode(root, STRIPE_NODE));
    const where = folderLabel(v);
    this.syncPanel(space, panel, body, enabled);
    this.stayInPlace(bar);
    const ids = bar.tabs.map((x) => x.tab.id);
    this.scrollTo(ids, this.offset, null);
    this.reveal(bar, ids);
    const onTabLine = () => h_flex().h(SHEET_TAB_HEIGHT).flex_none().gap(4).items_center();
    return h_flex().id("tabs-root").size_full().min_w(0).px(4).pl(lightsPadding(w, root, findNode(root, "sidebar"))).gap(4).items_end().bg(c.side)
      .font_family("Inter")
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_size_change(({ width }) => this.noteSize(width))
      .when(Boolean(where), el => el.child(onTabLine().child(where)))
      .child(this.tabStrip(v, ids))
      .child(onTabLine()
        .when(tabsOverflow(ids, this.widths, this.strip), el => el.child(barButton(v, "tab-list", icon("chevron-down", c.fg2, tk), () => this.openList(v, ids))))
        .child(barButton(v, "tab-new", icon("plus", c.fg2, tk), () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
        .when(!striped && enabled.includes("files"), el => el.child(panelButton(v, "files", tk.text.files, "mods/files/file.svg")))
        .when(!striped && enabled.includes("changes"), el => el.child(panelButton(v, "changes", tk.text.changes, "mods/changes/changes.svg")))
        .when(w?.buttons, el => windowButtons(v, el, w)));
  }
}
export default stillView(Tabs);
