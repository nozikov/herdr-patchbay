import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, VirtualListScrollHandle, v_virtual_list } from "gpui-base";
import { COLUMN, LIST_PT, wordsNotLaidOut } from "./look.js";
import { sideEmpty } from "./notices.js";
import { pathTip } from "./files.js";
import { linkPanel } from "./link-panel.js";
import { navLayers } from "./nav.js";
import { heldTop, splitAt, topOf } from "../hold.js";
import { designPx, designSize, windowZoom } from "../zoom.js";
import { RowHeights } from "../row-heights.js";

const MAX_ROW_H = 40000, UNSIZED_ROW_H = 60;
const HOVER_BAND_PX = 6;
const PLACE_ROW_MS = 400;
const BLANK_STAYS_MS = 1000;
const ROWS_BEFORE_THE_EDGE = 24;

const anchorHolds = (chat) => Boolean(chat.anchor) && Date.now() < chat.anchor.until;
const sum = (sizes) => sizes.reduce((all, size) => all + size, 0);

function queueLetter(m) {
  if (m.removed) return "r";
  if (m.sending) return "s";
  return m.failed ? "f" : "q";
}

export function belowSig(chat) {
  return `${chat.status()}|${chat.busy()}|${chat.subSig()}|${chat.conv?.waiting ? 1 : 0}|${(chat.queues.get(chat.addr) ?? []).map(queueLetter).join("")}|${chat.files.length}|${chat.boxKey}|${chat.note ? 1 : 0}|${chat.suggestions().length}|${chat.asksSig()}|${chat.talksSig()}`;
}

const drawable = (height) => (Number.isFinite(height) && height > 0 ? Math.min(height, MAX_ROW_H) : UNSIZED_ROW_H);

export const sizesOf = (chat, rows, keys) => rows.map((row, i) => drawable(chat.heights.get(keys[i]) ?? chat.guess(row)));

function rowInMind(chat, rows) {
  if (anchorHolds(chat)) return Math.max(0, rows.findIndex(({ id }) => id === chat.anchor.id));
  return chat.range?.start ?? rows.length - 1;
}

const rangeSig = (range) => (range ? `${range.start}-${range.end}` : "");

function heightCame(chat, { key, row }, { height: onScreen }, cx) {
  const height = designPx(onScreen);
  if (wordsNotLaidOut(row, height) || !chat.heights.set(key, height)) return;
  chat.stick ||= chat.pinned;
  chat.reanchor ||= anchorHolds(chat);
  cx.notify();
}

function unseenRow(chat, { key, row }, tk) {
  const drawnAs = `m${chat.measureGen}-`;
  return div().id(`${drawnAs}${key}`).flex_none().w_full()
    .on_size_change((size, cx) => heightCame(chat, { key, row }, size, cx))
    .child(chat.row(row, tk, drawnAs, true));
}

export function measurer(chat, rows, keys, tk) {
  chat.rangeMeasured = rangeSig(chat.range);
  const due = chat.heights.toMeasure(keys, { near: rowInMind(chat, rows), shown: chat.range });
  const unseen = v_flex().w_full().children(due.map((i) => unseenRow(chat, { key: keys[i], row: rows[i] }, tk)));
  return div().absolute().top(0).left(0).w(chat.width).h(0).opacity(0).overflow_hidden().child(unseen);
}

function towardsStart(chat, cx) {
  if (chat.pinned) { chat.pinned = false; cx.notify(); }
  if (chat.range && chat.range.start <= ROWS_BEFORE_THE_EDGE) chat.loadEarlier(cx);
}

function towardsEnd(chat, count, cx) {
  const below = count - (chat.range?.end ?? 0);
  if (chat.far && below <= ROWS_BEFORE_THE_EDGE) chat.loadLater(cx);
  if (chat.far || chat.pinned || !chat.range || below > 0) return;
  chat.pinned = true;
  chat.placeSeen();
  cx.notify();
}

export const onWheel = (chat, rows) => ({ delta }, cx) => {
  const up = designPx(delta?.y ?? 0);
  chat.placeLetGo();
  chat.leaveFiles(cx, true);
  chat.scrollTop = Math.max(0, (chat.scrollTop ?? 0) - up);
  if (up > 0) towardsStart(chat, cx);
  if (up < 0) towardsEnd(chat, rows.length, cx);
};

function listResized(chat, size, cx) {
  const before = chat.listH;
  chat.listH = designPx(size.height);
  if (!before || !chat.pinned || Math.abs(before - chat.listH) <= 0.5) return;
  chat.stick = true;
  cx.notify();
}

function pointerOver(chat, place, cx) {
  const band = Math.floor((place?.y ?? 0) / HOVER_BAND_PX);
  chat.overFiles(place, cx);
  if (band === chat.hoverBand) return;
  chat.hoverBand = band;
  cx.notify();
}

function pointerLeft(chat, cx) {
  chat.leaveFiles(cx);
  chat.hoverBand = null;
  cx.notify();
}

function virtualRows(chat, rows, { rows: drawn, sizes }, tk) {
  return v_virtual_list("chat-rows", drawn.length, sizes, (i) => drawn[i].id, (range) => chat.rangeRows(drawn, sizes, range, tk))
    .size_full().track_scroll(chat.scroll)
    .on_item_click((key, cx) => chat.clickRow(key, rows, cx))
    .on_item_secondary_click((key, e, cx) => chat.copyFilePath(key, rows, e, cx));
}

function rowsEl(chat, rows, { sizes, keys }, tk) {
  const body = v_flex().id("chat-body").relative().flex_1().min_h(0).pt(LIST_PT)
    .on_size_change((size, cx) => listResized(chat, size, cx))
    .on_mouse_move((e, cx) => pointerOver(chat, e.local_position, cx))
    .on_hover((hovered, cx) => { if (!hovered) pointerLeft(chat, cx); })
    .on_scroll_wheel(onWheel(chat, rows));
  const list = virtualRows(chat, rows, chat.placed(rows, sizes), tk);
  const over = [...navLayers(chat, tk, rows), pathTip(chat, tk, rows), linkPanel(chat, tk, rows)].filter(Boolean);
  return body.children([list, Scrollbar.vertical("chat-rows").absolute().inset_0(), measurer(chat, rows, keys, tk), ...over]);
}

export function emptyList(chat, tk) {
  if (chat.side) return sideEmpty(tk, tk.text["side.empty"]);
  if (!chat.tail?.path && chat.askingAt === chat.addr) return chat.notFound(tk);
  return chat.notice(tk, tk.text.empty, chat.tail?.path ? null : tk.text.emptyBody);
}

export function listBody(chat, rows, tk) {
  const below = belowSig(chat);
  if (below !== chat.below && chat.pinned) chat.stick = true;
  chat.below = below;
  if (chat.heights.widthChanged(chat.width)) chat.forgetHeights();
  const keys = rows.map((row) => chat.key(row)), sizes = sizesOf(chat, rows, keys);
  if (chat.pinned && chat.listH) chat.scrollTop = Math.max(0, sum(sizes) - (chat.listH - LIST_PT));
  return rows.length ? rowsEl(chat, rows, { sizes, keys }, tk) : emptyList(chat, tk);
}

function errorRow(chat, x, e, tk) {
  const message = String(e?.message ?? e);
  if (chat.renderErr?.message === message) Object.assign(chat.renderErr, { row: x.id, at: Date.now() });
  else {
    chat.renderErr = { message, row: x.id, at: Date.now(), logged: true };
    console.log(`patchbay-chat: row ${x.kind} ${x.id} could not be drawn: ${message}`);
  }
  return h_flex().w_full().justify_center().child(div().w_full().max_w(COLUMN + 2 * chat.gutter()).px(chat.gutter()).py(4).text_size(12.5).text_color(tk.color.wait).child(tk.text.renderError));
}

const nothingRead = () => ({
  pinned: true, blankSince: null, range: null, scroll: VirtualListScrollHandle.new(), listWas: null, placeDue: true, leftLast: null, newAt: null,
  width: 600, heights: new RowHeights(), natural: new Map(), measureGen: 0,
  opened: new Set(), unfolded: new Set(), workOpen: new Set(), results: new Map(), copied: null, codeWrap: true,
  pictures: new Map(), answerPaths: new Map(), diagrams: new Map(), diagramsSeen: new Map(),
});

export const listMethods = {
  initList() {
    Object.assign(this, nothingRead());
    this.forgetNav();
    this.forgetTexts();
  },

  forgetHeights() {
    this.heights.clear();
    this.measureGen++;
  },

  watchZoom(cx) {
    if (!this.shown) return;
    const zoom = windowZoom();
    if (zoom === this.zoomSeen) return;
    const first = this.zoomSeen === undefined;
    this.zoomSeen = zoom;
    if (first || !this.frameReported) return;
    Object.assign(this, designSize(this.frameReported));
    cx.notify();
  },

  measurePending() {
    return Boolean(this.shown && this.range && rangeSig(this.range) !== this.rangeMeasured);
  },

  watchMeasured(cx) {
    if (this.measurePending()) cx.notify();
  },

  watchBlank(cx) {
    if (!this.blankSince || Date.now() - this.blankSince < BLANK_STAYS_MS) return;
    this.blankSince = null;
    this.forgetHeights();
    this.anchor = null; this.pinned = !this.far; this.stick = true;
    cx.notify();
  },

  rangeRows(rows, sizes, range, tk) {
    const { start, end } = range;
    this.range = range;
    this.endDrawn = end >= rows.length;
    const drewSome = end > start;
    this.blankSince = drewSome || !rows.length ? null : this.blankSince ?? Date.now();
    this.scrolledTo(topOf(sizes, start), sizes[start] ?? 0);
    return rows.slice(start, end).map((row, i) => this.rowInList(row, sizes[start + i], tk));
  },

  scrolledTo(top, height) {
    const inside = (this.scrollTop ?? 0) - top;
    if (inside < 0 || inside >= height) this.scrollTop = top;
  },

  rowInList(row, height, tk) {
    const mayStandOut = Boolean(row.bar) && row.kind !== "band" && !row.cut;
    const look = this.rowOrError(row, tk);
    return div().relative().w_full().h(height).when(!mayStandOut, (el) => el.overflow_hidden())
      .child(row.cut ? div().absolute().left(0).right(0).top(-row.cut).child(look) : look);
  },

  rowOrError(row, tk) {
    try { return this.row(row, tk, `v${this.measureGen}-`); } catch (e) { return errorRow(this, row, e, tk); }
  },

  placeRow(id) {
    this.anchor = { id, until: Date.now() + PLACE_ROW_MS, hold: "place" };
    this.reanchor = true;
  },

  wantedTop(rows, sizes) {
    if (this.reanchor) {
      this.reanchor = false;
      const a = this.anchor, i = anchorHolds(this) ? rows.findIndex((r) => r.id === a.id) : -1;
      if (i >= 0) return Math.max(0, topOf(sizes, i) + Math.round((a.part ?? 0) * sizes[i]) - (a.above ?? 0));
    }
    if (this.pinned || anchorHolds(this)) return null;
    return heldTop(this.listWas, this.scroll.offset?.().y, rows, sizes);
  },

  placed(rows, sizes) {
    const want = this.wantedTop(rows, sizes);
    const drawn = want === null ? { rows, sizes } : splitAt(rows, sizes, want);
    if (want !== null) this.scroll.scroll_to_item(drawn.index, "top");
    if (this.stick && this.pinned) this.scroll.scroll_to_bottom();
    this.stick = false;
    this.listWas = { rows: drawn.rows, sizes: drawn.sizes, room: this.listH };
    return drawn;
  },
};
