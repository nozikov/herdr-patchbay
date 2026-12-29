import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import * as attach from "../attach.js";
import { adapterFor } from "../agents/index.js";
import { SANS } from "./look.js";
import { designPx, designSize } from "../zoom.js";
import { sideEmpty } from "./notices.js";
import { awaitsAgent } from "../chat/target.js";
import { branchList, replyingTo } from "./side-head.js";

function sideScreenOf({ addr, phase, conv, branchListOpen }) {
  if (branchListOpen) return "side-list";
  if (addr && phase === "ready" && conv) return null;
  if (!addr) return "side-blank";
  return phase === "ended" ? "side-ended" : "side-empty";
}

export function screenOf(chat) {
  const { side, addr, phase, conv, kind } = chat;
  const sideScreen = side ? sideScreenOf(chat) : null;
  if (sideScreen) return sideScreen;
  if (!addr) return awaitsAgent(chat) ? "blank" : "none";
  if (phase === "ended") return "ended";
  if (phase === "unsupported") return "unsupported";
  if (phase === "none") return adapterFor(kind)?.choices ? "picker" : "notFound";
  if (phase === "finding" || !conv) return "opening";
  return "list";
}

const SCREENS = {
  blank: () => div().flex_1(),
  "side-list": (chat, tk) => branchList(chat, tk),
  "side-blank": (chat, tk) => sideEmpty(tk, ""),
  "side-ended": (chat, tk) => sideEmpty(tk, tk.text.ended),
  "side-empty": (chat, tk) => sideEmpty(tk, tk.text["side.empty"]),
  none: (chat, tk) => chat.notice(tk, tk.text.none),
  ended: (chat, tk) => chat.notice(tk, tk.text.ended),
  unsupported: (chat, tk) => chat.notice(tk, tk.text.unsupported, tk.text.unsupportedBody),
  picker: (chat, tk) => chat.conversationPicker(tk),
  notFound: (chat, tk) => chat.notFound(tk),
  opening: (chat, tk) => chat.notice(tk, tk.text.opening),
};

export const screenEl = (chat, tk, screen) => SCREENS[screen](chat, tk);

const act = (fn) => (_e, cx) => { cx.stop_propagation(); fn(cx); };

export function frame(chat, tk, content, cx) {
  const c = tk.color;
  const root = v_flex().id("chat").size_full().bg(c.panel).text_color(c.fg).font_family(SANS).text_size(13)
    .on_size_change((reported, cx) => {
      const size = designSize(reported);
      chat.frameReported = reported;
      if (Math.abs(size.width - chat.width) > 1) chat.width = size.width;
      chat.height = size.height;
      if (chat.pinned) chat.stick = true;
      cx.notify();
    })
    .on_mouse_down("left", (e) => { chat.press = { x: designPx(e.local_position?.x), y: designPx(e.local_position?.y), at: Date.now() }; })
    .key_context(chat.side ? "pb_chat_side" : "pb_chat")
    .on_action("pb_chat_find", act((cx) => chat.openFind(cx)))
    .on_action("pb_chat_up", act((cx) => chat.goUp(cx)))
    .on_action("pb_chat_end", act((cx) => chat.goEnd(cx)))
    .on_drop((e, cx) => { if (!chat.addr) return; chat.addFiles(attach.paths(e.paths ?? [])); chat.box.focus(); cx.notify(); });
  const quoted = chat.side && Boolean(chat.branch?.quote) && !chat.branchListOpen;
  return root.child(chat.header(tk) ?? div()).when(quoted, (el) => el.child(replyingTo(chat, tk))).child(content)
    .child(chat.statusRow(tk) ?? div())
    .when(Boolean(chat.error), (el) => el.child(div().flex_none().px(chat.gutter()).py(4).text_size(12).text_color(c.wait).truncate().child(chat.error)))
    .child(chat.restartRow(tk) ?? div())
    .child(chat.footer(tk, cx) ?? div()).child(div().flex_none().h(12));
}
