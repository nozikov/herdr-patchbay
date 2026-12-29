import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { COLUMN, MONO, rBox } from "./look.js";
import { onPress, words } from "./blocks.js";

const EMPTY_MAX_W = 240, BODY_MAX_W = 360;

const inTheMiddle = (child) => v_flex().flex_1().min_h(0).px(24).items_center().justify_center().child(child);

export const sideEmpty = (tk, text) => inTheMiddle(words(text, 12, tk.color.fg3).max_w(EMPTY_MAX_W).text_center());

function conversationCard(chat, tk, row) {
  const { color: c } = tk, { id, title } = row;
  return v_flex().id(`chat-link-${id}`).px(16).py(10).gap(4).rounded(rBox(tk)).bg(c.raise).cursor_pointer()
    .on_click(onPress((cx) => chat.chooseConversation(row, cx)))
    .children([div().truncate().text_size(13).font_weight(500).tooltip(title).child(title || id), words(id, 11, c.fg3).font_family(MONO)]);
}

const link = (tk, id, label, act) => words(label, 12, tk.color.acc).id(id).cursor_pointer().on_click(onPress(act));

function lookAgain(chat) {
  chat.choicesFor = null;
  chat.wakeUp?.();
}

export const noticeMethods = {
  notice(tk, title, body = null, more = null) {
    const { color: c } = tk;
    const said = [words(title, 14, c.fg).font_weight(600), ...(body ? [div().max_w(BODY_MAX_W).text_center().text_size(12).text_color(c.fg2).child(body)] : []), ...(more ? [more] : [])];
    return inTheMiddle(v_flex().px(24).py(16).gap(6).items_center().rounded(rBox(tk)).bg(c.raise).children(said));
  },

  notFound(tk) {
    const T = tk.text;
    return this.notice(tk, T.notFound, T.notFoundBody, link(tk, "chat-nf-terminal", T.openTerminal, () => this.openTerminal()));
  },

  conversationPicker(tk) {
    const { color: c, text: T } = tk, found = this.choices ?? [];
    const list = found.length ? found.map((row) => conversationCard(this, tk, row)) : [div().text_size(12).text_color(c.fg2).child(T.notFoundBody)];
    return v_flex().id("chat-link").flex_1().min_h(0).p(24).items_center().overflow_y_scrollbar()
      .child(v_flex().flex_none().w_full().max_w(COLUMN).gap(12).children([
        words(T.linkTitle, 18, c.fg).font_weight(600), div().text_size(13).text_color(c.fg2).child(T.linkBody), ...list,
        link(tk, "chat-link-refresh", T.linkRefresh, () => lookAgain(this)), link(tk, "chat-link-new", T.linkNew, (cx) => this.startFresh(cx))]));
  },
};
