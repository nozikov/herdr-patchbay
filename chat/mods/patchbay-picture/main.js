import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { props, closeOverlay } from "herdr";
import { PageView, openPage } from "./page-view.js";
import { pageParts, pageButton } from "./ui/page-parts.js";

const BAR_H = 36, CLOSE = 22, ALIVE_MS = 1000;

export default class Picture extends View {
  init(_props, cx) {
    this.p = props() ?? {};
    this.handle = cx.focus_handle();
    cx.timer.after(0, () => this.handle.focus());
    if (!this.p.page) return;
    const { color, size, text } = this.p;
    this.tk = { color, size, text: text ?? {} };
    this.page = new PageView();
    this.draw(false, cx);
    cx.timer.every(ALIVE_MS, (cx) => this.page.alive(cx));
  }

  draw(fresh, cx) {
    this.page.take(this.p.page, { dark: this.p.dark !== false, fresh }, cx);
  }

  shut() {
    closeOverlay(this.p.overlay);
  }

  keyDown(e, cx) {
    if (this.page?.key(e.keystroke ?? e.key, cx)) cx.stop_propagation();
  }

  bar() {
    const { color: c, size, name } = this.p;
    return h_flex().h(BAR_H).flex_none().pl(12).pr(8).gap(8).items_center()
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(c.fg2).child(name ?? ""))
      .when(Boolean(this.page), (x) => x
        .when(!this.page.busy(), (b) => b.child(pageButton("pb-page-refresh", this.tk.text["page.refresh"], this.tk, (cx) => this.draw(true, cx))))
        .child(pageButton("pb-page-open", this.tk.text["page.browser"], this.tk, (cx) => cx.spawn(async () => { await openPage(this.p.page); }))))
      .child(div().id("pb-picture-close").size(CLOSE).flex_none().flex().items_center().justify_center().rounded(size.r).cursor_pointer()
        .text_color(c.fg3).hover((s) => s.bg(c.raise).text_color(c.fg))
        .on_click((_e, cx) => { cx.stop_propagation(); this.shut(); })
        .child(svg("mods/patchbay-picture/x.svg").size(size.icon)));
  }

  pictureBody() {
    const { path, w, h, color: c, size } = this.p;
    return h_flex().id("pb-picture-body").flex_1().min_h(0).items_center().justify_center().rounded_b(size.rBox).bg(c.canvas).cursor_pointer()
      .on_click(() => this.shut())
      .child(image(path).w(w).h(h).flex_none().rounded_b(size.rBox));
  }

  render() {
    const { path, w, color: c, size } = this.p;
    if (!(path || this.page) || !c) return div().track_focus(this.handle);
    return v_flex().id("pb-picture").size_full().rounded(size.rBox).overflow_hidden().bg(c.panel).font_family("Inter").track_focus(this.handle)
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .child(this.bar())
      .child(this.page ? v_flex().flex_1().min_h(0).pb(size.rBox).child(pageParts(this.page, this.tk, w)) : this.pictureBody());
  }

  close() {
    this.page?.close();
  }
}
