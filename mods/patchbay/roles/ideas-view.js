import { closeOverlay, props, settings } from "herdr";
import { ideaGroups } from "../lib/ideas.js";
import { ALL, isPlace, placesOf, among, projectOfPlace, projectPlace } from "../lib/ideas-places.js";
import { moveSel } from "../lib/jump.js";
import { t } from "../lib/i18n.js";
import { ideasView } from "../ui/ideas.js";
import { ideaTop, LIST_SIZES } from "../ui/ideas-list.js";
import { openUrl } from "../io.js";
import { tok, TASKS_SIZE } from "./shared.js";

function windowWidth() {
  const shown = globalThis.window?.viewport_size?.()?.width;
  return shown > 0 ? Math.min(TASKS_SIZE.width, shown / (settings()?.zoom || 1)) : TASKS_SIZE.width;
}

const WIDER = [(iw) => iw.find.set_value(""), (iw) => { iw.by = "all"; }, (iw) => { iw.place = ALL; }];

export const ideasViewMethods = {
  ideaFieldTaken(finding, cx) {
    if (!this.ideaLeave(cx)) return;
    this.iw.finding = finding;
    cx.notify();
  },

  ideaTypedIn(finding, cx) {
    const iw = this.iw;
    if (iw.finding === finding || !(finding ? iw.find : iw.input).value()) return;
    iw.finding = finding;
    cx.notify();
  },

  ideaFocusBack() {
    const { done, editing, note } = this.iw;
    if (!done) ((editing && note) || this.ideaFieldNow()).focus();
  },

  ideaFieldNow() {
    const { picking, finding, find, input } = this.iw;
    return picking?.find || (finding ? find : input);
  },

  ideaTyped() {
    return this.ideaFieldNow().value() !== "";
  },

  ideaFieldSelect() {
    const field = this.ideaFieldNow();
    field.set_selected_range({ start: 0, end: field.value().length });
  },

  ideaFieldErase(cx) {
    const field = this.ideaFieldNow(), text = field.value(), { start, end } = field.selected_range();
    const from = start === end ? 0 : start;
    field.set_value(text.slice(0, from) + text.slice(end));
    field.set_selected_range({ start: from, end: from });
    if (field === this.iw.find) this.ideasRefiltered(cx);
    cx.notify();
  },

  ideaWidthRead(cx) {
    const iw = this.iw, width = windowWidth();
    if (iw.width === width) return;
    iw.width = width;
    cx.notify();
  },

  ideaInView() {
    const { scroll, sel, dark, density } = this.iw, groups = ideaGroups(this.ideaRowsNow());
    const at = groups.order.findIndex((r) => r.id === sel), height = scroll.viewport_size?.().height ?? 0;
    if (at < 0 || !height) return false;
    const tk = tok(dark, density), top = ideaTop(groups, at, tk) - scroll.offset().y;
    return top + LIST_SIZES(tk).row > 0 && top < height;
  },

  ideaReveal(id) {
    for (const widen of WIDER) {
      if (this.ideaRowsNow().some((r) => r.id === id)) return;
      widen(this.iw);
    }
  },

  ideasRefiltered(cx) {
    this.iw.anchor = null;
    this.ideaPicking(false, cx);
    this.ideaSettle();
    this.ideaShow();
    cx.notify();
  },

  ideaPlace(place, cx) {
    Object.assign(this.iw, { place, placesOpen: false });
    this.ideaLeave(cx);
    this.ideasRefiltered(cx);
  },

  ideasPlaces() {
    const iw = this.iw, all = this.ideasAll();
    return placesOf(all, among(all, { query: iw.find.value(), by: iw.by }), { config: this.config, now: Date.now(), picked: iw.place });
  },

  ideaPlaceMove(delta, cx) {
    if (this.iw.picking || this.iw.editing) return;
    const places = this.ideasPlaces(), at = Math.max(0, places.findIndex((p) => p.id === this.iw.place));
    this.ideaPlace(places[moveSel(at, delta, places.length)].id, cx);
  },

  ideasWriteIn(finding, cx) {
    if (!this.ideaLeave(cx)) return;
    this.ideaPicking(false, cx);
    this.iw.finding = finding;
    this.ideaFocusBack();
    cx.notify();
  },

  ideasFindClear(cx) {
    const iw = this.iw;
    iw.find.set_value("");
    iw.finding = false;
    this.ideaFocusBack();
    this.ideasRefiltered(cx);
  },

  ideasPlacesShut(cx) {
    if (!this.iw.placesOpen) return;
    this.iw.placesOpen = false;
    cx.notify();
  },

  ideasEscape(cx) {
    const iw = this.iw;
    if (iw.editing) this.ideaEdit(false, cx);
    else if (iw.picking) this.ideaPicking(false, cx);
    else if (iw.placesOpen) this.ideasPlacesShut(cx);
    else if (iw.marks.length) this.ideaUnmark(cx);
    else if (iw.find.value()) this.ideasFindClear(cx);
    else closeOverlay(props().overlay);
  },

  ideaPresses() {
    const iw = this.iw, presses = {
      restore: (cx) => this.ideaRestore(cx),
      click: (id, modifiers, cx) => this.ideaClick(id, modifiers, cx),
      mark: (id, cx) => this.ideaMark(id, cx),
      unmark: (cx) => this.ideaUnmark(cx),
      place: (id, cx) => this.ideaPlace(id, cx),
      placesList: (cx) => { iw.placesOpen = !iw.placesOpen; cx.notify(); },
      by: (by, cx) => { iw.by = by; this.ideasRefiltered(cx); },
      press: (cx) => this.ideasPlacesShut(cx),
    };
    return Object.fromEntries(Object.entries(presses).map(([name, act]) => [name, (...args) => { act(...args); this.ideaFocusBack(); }]));
  },

  ideaHandlers() {
    const iw = this.iw;
    return {
      ...this.ideaPresses(),
      go: (row) => this.ideaGo(row),
      edit: (row, cx) => this.ideaEdit(true, cx, row),
      save: (row, cx) => this.ideaSave(row, cx),
      cancel: (cx) => this.ideaEdit(false, cx),
      start: (row, cx) => this.ideaAct(row, "start", cx),
      issue: (row, cx) => this.ideaAct(row, "issue", cx),
      remove: (row, cx) => { this.ideaRemove(row, cx); this.ideaFocusBack(); },
      markMove: (delta, cx) => this.ideaMarkMove(delta, cx),
      markAll: (cx) => this.ideaMarkAll(cx),
      toggleProject: (row, cx) => (iw.picking ? this.ideaPicking(false, cx) : this.ideaPicking(true, cx, row)),
      closeProject: (cx) => this.ideaPicking(false, cx),
      pickProject: (id, cx) => this.ideaMove(id, cx),
      toggleList: () => {},
      move: (delta, cx) => this.moveIdeas(delta, cx),
      placeMove: (delta, cx) => this.ideaPlaceMove(delta, cx),
      erase: (cx) => this.ideaFieldErase(cx),
      find: (cx) => this.ideasWriteIn(true, cx),
      write: (cx) => this.ideasWriteIn(false, cx),
      clear: (cx) => this.ideasFindClear(cx),
      link: (url, cx) => cx.spawn(async () => { await openUrl(url); }),
      escape: (cx) => this.ideasEscape(cx),
      close: () => closeOverlay(props().overlay),
    };
  },

  renderIdeas() {
    const iw = this.iw, tk = tok(iw.dark, iw.density);
    if (!isPlace(iw.place, this.config)) iw.place = ALL;
    iw.shown = this.ideaRowsNow();
    const all = this.ideasAll(), current = this.ideaCurrent(), own = projectOfPlace(this.config, iw.place);
    const target = own ?? projectOfPlace(this.config, projectPlace(iw.projectId));
    const marked = iw.marks.length ? all.filter((r) => iw.marks.includes(r.id)) : null;
    const pickingNow = iw.picking && (marked || iw.picking.ids.includes(current?.id));
    return ideasView({ lang: iw.lang, now: Date.now(), rows: iw.shown, total: all.length, places: this.ideasPlaces(), place: iw.place, by: iw.by,
      query: iw.find.value().trim(), target: target ? target.name || target.id : null, oneProject: Boolean(own), removed: this.ideasRemovedNow().length },
    { input: iw.input, find: iw.find, finding: iw.finding, typed: () => this.ideaTyped(), scroll: iw.scroll, width: iw.width ?? windowWidth(), placesOpen: iw.placesOpen,
      current, marked, editing: iw.editing && current?.id === iw.editId, lost: Boolean(iw.lost), note: iw.note,
      picking: pickingNow ? { find: iw.picking.find, choices: this.ideaChoices() } : null }, tk, (k, p) => t(iw.lang, k, p), this.ideaHandlers());
  },
};
