import { div } from "gpui-kit";
import { v_flex, h_flex, Popup } from "gpui-base";
import { formatClock, formatWhen } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { viewTabs, worldMark } from "./kit.js";
import { segmented, searchField } from "./controls.js";
import { epicAddList } from "./epic-add.js";

export const SOURCES = ["jira", "gitlab", "github"];
const TITLE_TO_TABS = 8;
const LOCAL_BARS = new Set(["sessions"]);
const FIND_TO_EPIC = 8;

const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };

export function sourcesOf(m) {
  const sources = m.state?.sources ?? {};
  const connected = SOURCES.filter((k) => sources[k]?.connected);
  return { sources, connected, failing: connected.filter((k) => sources[k]?.error != null) };
}

function updatedAt(m) {
  const sameDay = new Date(m.updated).toDateString() === new Date(m.now).toDateString();
  return sameDay ? formatClock(m.updated) : formatWhen(m.lang, m.updated, m.now);
}

function statusLine(m, tk, t) {
  const c = tk.color, { connected, failing, sources } = sourcesOf(m);
  const updatedShown = m.updated != null && Boolean(m.board) && connected.length > 0;
  return h_flex().flex_none().gap(4).items_center().text_size(12).text_color(c.fg3)
    .when(Boolean(m.busy), (x) => x.child(div().whitespace_nowrap().child(t("tasks.updating"))))
    .when(!m.busy && updatedShown, (x) => x.child(div().whitespace_nowrap().child(t("tasks.updated", { time: updatedAt(m) }))))
    .children(failing.flatMap((k, i) => [
      ...(updatedShown || i > 0 ? [div().child(t("sep"))] : []),
      div().id(`pb-tasks-fail-${k}`).whitespace_nowrap().text_color(c.fg2).tooltip(String(sources[k].error)).child(t(`tasks.failed.${k}`)),
    ]));
}

function iconButton(id, name, { tip, busy = false, onClick }, tk) {
  return div().id(id).size(tk.board.iconButton).flex().flex_none().items_center().justify_center().rounded(tk.size.r)
    .tooltip(tip)
    .when(busy, (x) => x.opacity(tk.board.busy))
    .when(!busy, (x) => x.cursor_pointer().hover((s) => s.bg(tk.color.raise)).on_click(stop(onClick)))
    .child(icon(name, tk.color.fg3, tk));
}

function addButton(m, tk, t, h) {
  const plus = iconButton("pb-tasks-add", "plus", { tip: t("tasks.tab.add"), onClick: (cx) => h.add(cx) }, tk)
    .on_mouse_down("left", (e, cx) => h.addPress?.(e, cx));
  return Popup.new("pb-tasks-add-pop", plus).anchor("top_left")
    .when(Boolean(m.add?.open), (x) => x.content(epicAddList(m.add, tk, t, h)));
}

const DOUBLE_CLICK = 2;

function tabs(m, tk, t, h) {
  const items = m.tabs.map((x) => (x.closable ? { ...x, closeTip: t("tasks.tab.close"), over: m.tabOver === x.id,
    onClose: (_e, cx) => h.closeTab(x.id, cx), onOver: (on, cx) => h.tabOver?.(x.id, on, cx) } : x));
  const renames = new Set(items.filter((x) => x.closable).map((x) => x.id));
  const pick = (id, e, cx) => {
    h.tab(id, cx);
    if (e?.click_count === DOUBLE_CLICK && renames.has(id)) h.tabRename?.(id, cx);
  };
  return h_flex().flex_none().gap(tk.board.gap).items_center()
    .child(viewTabs("pb-tasks-view", items, m.tab, pick, tk))
    .child(addButton(m, tk, t, h));
}

function lineOne(m, tk, t, h) {
  const B = tk.board;
  return h_flex().h(B.head).flex_none().px(B.pad).gap(B.gap + TITLE_TO_TABS).items_center()
    .child(div().flex_none().text_size(16).font_weight(600).child(t("tasks.title")))
    .child(tabs(m, tk, t, h))
    .child(div().flex_1().min_w(0))
    .when(!LOCAL_BARS.has(m.bar.kind), (x) => x.child(statusLine(m, tk, t))
      .child(iconButton("pb-tasks-refresh", "refresh", { tip: t("tasks.refresh"), busy: Boolean(m.busy), onClick: (cx) => h.refresh(cx) }, tk)))
    .child(div().id("pb-tasks-x").flex().flex_none().cursor_pointer().child(icon("x", tk.color.fg3, tk))
      .on_click(stop((cx) => h.close(cx))));
}

function findField(m, tk, h) {
  return searchField("pb-tasks-find", m.find.input, { focused: m.find.focused, width: tk.board.find,
    onClear: (_e, cx) => { h.clear(cx); h.focusFind?.(cx); } }, tk);
}

function boardBar(bar, m, tk, t, h) {
  const worlds = bar.worlds ?? [];
  return (x) => x
    .when(Boolean(m.board && m.find), (s) => s.child(findField(m, tk, h)))
    .child(div().id("pb-tasks-since").flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg2)
      .when(Boolean(bar.since), (s) => s.tooltip(bar.since)).child(bar.since ?? ""))
    .when(Boolean(m.board) && worlds.length > 0, (s) => s.child(worldPick({ ...bar, worlds }, tk, t, h)));
}

function worldPick(bar, tk, t, h) {
  return segmented("pb-tasks-world", [["all", t("tasks.world.all")], ...bar.worlds.map((w) => [w.id, w.name, Boolean(w.news), w.pic])], bar.world ?? "all",
    (v, _e, cx) => h.world(v, cx), tk);
}

function sessionsBar(bar, m, tk, t, h) {
  return (x) => x
    .when(Boolean(m.find), (s) => s.child(findField(m, tk, h)))
    .child(div().flex_1().min_w(0))
    .when(bar.worlds.length > 0, (s) => s.child(worldPick(bar, tk, t, h)));
}

function epicBar(bar, m, tk, t, h) {
  const c = tk.color;
  return (x) => x.gap(8)
    .when(Boolean(m.find), (s) => s.child(findField(m, tk, h).mr(tk.board.gap - FIND_TO_EPIC)))
    .child(worldMark(bar.hue, tk, bar.pic))
    .child(div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(500).text_color(c.fg2).child(bar.key))
    .child(div().min_w(0).truncate().text_size(14).font_weight(600).when(!bar.branch, (s) => s.flex_1()).child(bar.title ?? ""))
    .when(Boolean(bar.branch), (s) => s.child(div().flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(11)
      .text_color(c.fg3).child(bar.branch)))
    .when(bar.all != null, (s) => s.child(div().flex_none().text_size(12).text_color(c.fg2)
      .child(t("epic.doneOf", { done: bar.done, all: bar.all }))))
    .when(Boolean(bar.url), (s) => s.child(div().id("pb-tasks-epic-url").flex().flex_none().cursor_pointer()
      .tooltip(t("tasks.open")).hover((y) => y.opacity(tk.board.hover))
      .child(icon("external", c.fg3, tk)).on_click(stop((cx) => h.epicUrl(cx)))));
}

const BARS = { epic: epicBar, sessions: sessionsBar };

function lineTwo(m, tk, t, h) {
  const fill = (BARS[m.bar.kind] ?? boardBar)(m.bar, m, tk, t, h);
  return fill(h_flex().h(tk.size.head).flex_none().px(tk.board.pad).gap(tk.board.gap).items_center());
}

export function tasksHead(m, tk, t, h) {
  return v_flex().flex_none().child(lineOne(m, tk, t, h)).child(lineTwo(m, tk, t, h));
}
