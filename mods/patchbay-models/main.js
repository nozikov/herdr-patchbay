import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, setShared, closeOverlay } from "herdr";

const RESTARTREQ = "patchbay.chat.restartreq";
const W = 300, HEAD = 24, ROW = 28, SEP = 9, SEG = 32, FOOT = 36;
const CHECK = 16, UNOPENED_H = 40;

const providerOf = ({ provider }) => (typeof provider === "string" && provider ? provider : null);

const onPress = (act) => (_e, cx) => {
  cx.stop_propagation();
  act();
  cx.notify();
};

function levelChip(el, on, c, onClick) {
  return el.h(26).px(9).items_center().justify_center().flex_none().rounded(7)
    .whitespace_nowrap().text_size(12)
    .when(on, (x) => x.bg(c.sel).text_color(c.fg).font_weight(600))
    .when(!on, (x) => x.bg(c.raise).font_weight(500).text_color(c.fg2).cursor_pointer().hover((s) => s.text_color(c.fg))
      .on_click(onClick));
}

export default class ModelMenu extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    const { model = null, effort = null } = this.p.current ?? {};
    this.was = { model, effort };
    this.sel = this.was;
    this.handle = cx.focus_handle();
    cx.timer.after(0, () => this.handle.focus());
  }

  get models() {
    return this.p.menu?.models ?? [];
  }

  modelOf({ model }) {
    return this.models.find(({ id }) => id === model);
  }

  effortOf(pick) {
    return pick.effort ?? this.modelOf(pick)?.defaultEffort ?? null;
  }

  effortName(effort) {
    return this.p.text.levels?.[effort] ?? effort;
  }

  choose({ id, efforts }) {
    const { effort } = this.sel;
    this.sel = { model: id, effort: efforts.includes(effort) ? effort : null };
  }

  changed() {
    const { sel, was } = this, effort = this.effortOf(sel);
    const model = sel.model === was.model ? null : this.modelOf(sel)?.name ?? sel.model;
    return [model, effort && effort !== this.effortOf(was) ? this.effortName(effort) : null].filter(Boolean);
  }

  restart() {
    const { addr, overlay } = this.p;
    setShared(RESTARTREQ, { addr, at: Date.now(), pick: { model: this.sel.model, effort: this.effortOf(this.sel) } });
    closeOverlay(overlay);
  }

  heading(label) {
    return div().flex_none().h(HEAD).px(8).pt(8).text_size(11).text_color(this.p.color.fg3).child(label);
  }

  row() {
    return h_flex().flex_none().h(this.p.size.row ?? ROW).px(8).gap(8).items_center();
  }

  provider(name) {
    return this.row().child(div().text_size(11).font_weight(600).text_color(this.p.color.fg3).child(name));
  }

  modelRow(model) {
    const { color: c, size } = this.p;
    const mark = div().flex_none().size(CHECK).children(model.id === this.sel.model ? [svg("mods/patchbay-models/check.svg").size(CHECK).text_color(c.fg)] : []);
    return this.row().id(`pb-model-${model.id}`).rounded(size.r).cursor_pointer().hover((look) => look.bg(c.raise))
      .on_click(onPress(() => this.choose(model))).children([div().flex_1().min_w(0).truncate().child(model.name), mark]);
  }

  modelList() {
    const rows = this.models.flatMap((model, i, all) => {
      const provider = providerOf(model), begins = provider && (i === 0 || providerOf(all[i - 1]) !== provider);
      return begins ? [this.provider(provider), this.modelRow(model)] : [this.modelRow(model)];
    });
    return v_flex().id("pb-model-list").flex_1().min_h(0).overflow_y_scrollbar().children(rows);
  }

  effortChip(effort, chosen) {
    const choose = onPress(() => { this.sel = { ...this.sel, effort }; });
    return levelChip(h_flex().id(`pb-level-${effort}`), chosen, this.p.color, choose).child(this.effortName(effort));
  }

  effortPart() {
    const efforts = this.modelOf(this.sel)?.efforts ?? [], chosen = this.effortOf(this.sel);
    if (!efforts.length) return [];
    const chips = h_flex().flex_none().flex_wrap().min_h(SEG).px(4).py(2).gap(4).items_center().children(efforts.map((effort) => this.effortChip(effort, effort === chosen)));
    return [this.heading(this.p.text.reasoning ?? ""), chips];
  }

  restartPart() {
    const { color: c, size, live, text: T } = this.p, changed = this.changed();
    if (!changed.length) return [];
    const words = live && !this.modelOf(this.sel)?.restarts ? T.switch : T.restart;
    const button = h_flex().id("pb-model-restart").w_full().h(28).px(10).items_center().justify_center().rounded(size.r).cursor_pointer()
      .bg(c.btn ?? c.acc).text_color(c.accFg).font_weight(500).hover((look) => look.opacity(0.88)).on_click(onPress(() => this.restart()))
      .child(div().truncate().child((words ?? "{what}").replace("{what}", changed.join(" · "))));
    return [div().flex_none().h(FOOT).pt(8).child(button)];
  }

  menu() {
    const { color: c, size, text: T } = this.p;
    const line = div().flex_none().h(SEP).p(4).child(div().w_full().h(1).bg(c.line));
    return v_flex().id("pb-model-menu").w_full().flex_1().min_h(0).p(4).rounded(size.r).bg(c.panel).border_1().border_color(c.line)
      .font_family("Inter").text_size(12.5).text_color(c.fg)
      .children([this.heading(T.head ?? ""), this.modelList(), line, ...this.effortPart(), ...this.restartPart()]);
  }

  render(_cx) {
    const { color, menu, height = UNOPENED_H } = this.p, openedByChat = Boolean(color && menu);
    const area = v_flex().id("pb-model-area").w(W).h(height).justify_end().track_focus(this.handle);
    return openedByChat ? area.child(this.menu()) : area;
  }
}
