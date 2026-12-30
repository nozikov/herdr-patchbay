import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared } from "herdr";
import { agents, sessionRows } from "../live.js";
import { BINDINGS } from "../binding.js";
import { adapterFor } from "../agents/index.js";
import { sideHead } from "./side-head.js";
import { wayBack } from "./talks.js";
import { standsAlone } from "../alone.js";

const HEAD = 36;
const SWITCH = 26;
const NO_LINE = "#00000000";

function tabLook(el, on, c) {
  return el.text_size(13).font_weight(on ? 600 : 500).text_color(on ? c.fg : c.fg3)
    .border_b_2().border_color(on ? c.acc : NO_LINE);
}

function viewOption(c, p, v, label, on) {
  return tabLook(h_flex().id(`pb-chat-view-${v}`).h(SWITCH).flex_none().items_center().whitespace_nowrap(), on, c)
    .when(!on, (el) => el.cursor_pointer()
      .on_click((_e, cx) => { cx.stop_propagation(); this.openTerminal(); }))
    .child(label);
}

function sessionName(chat) {
  if (!chat.addr) return "";
  const row = sessionRows().find((r) => r.address === chat.addr);
  return row?.name || agents().find((x) => x.address === chat.addr)?.title || "";
}

const noLogYetWithChoices = (chat) => chat.phase === "ready" && Boolean(chat.conv) && !chat.tail?.path && Boolean(chat.choices?.length);

export const headerMethods = {
  header(tk) {
    if (this.side) return this.branch ? sideHead(this, tk) : null;
    const c = tk.color, V = tk.view;
    const name = sessionName(this), way = wayBack(this, tk);
    const opt = (v, label, on) => viewOption.call(this, c, null, v, label, on);
    return h_flex().id("pb-chat-head").flex_none().h(HEAD).px(12).gap(8).items_center()
      .border_b(1).border_color(c.line)
      .children([way?.back, div().flex_1().min_w(0).truncate().text_size(13).font_weight(600).text_color(c.fg).child(name), way?.from].filter(Boolean))
      .when(Boolean(adapterFor(this.kind)?.bindsConversations) && (Boolean(shared(BINDINGS)?.[this.addr]?.manual) || noLogYetWithChoices(this)), (el) => el.child(
        div().id("chat-change-conversation").text_size(12).text_color(c.fg3).cursor_pointer()
          .on_click((_e, cx) => this.changeConversation(cx)).child(tk.text.linkChange)))
      .when(!(this.alone ??= standsAlone()), (el) => el.child(h_flex().id("pb-chat-view").flex_none().h(SWITCH).gap(14).items_center().tooltip(V.hint)
        .child(opt("terminal", V.terminal, false))
        .child(opt("chat", V.chat, true))));
  },
};
