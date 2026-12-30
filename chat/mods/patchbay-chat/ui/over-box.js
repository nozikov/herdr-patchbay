import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { say, elapsed, commandsLeftWords } from "../phrases.js";
import { slateWord, updatingTo } from "../chat/slate-watch.js";
import { tint } from "./look.js";
import { led } from "./led.js";
import { cutLine, glyph, iconButton, inColumn, mono, onPress } from "./blocks.js";
import { queueRows } from "./queue-rows.js";

const ENDED_BEFORE_WORK_MS = 2000;
const ASKS = "slate.asks";
const AWAY = new Set(["slate.clear", "slate.update", ASKS]);

function begunAt({ turns, items }, workingSince) {
  const { start = 0, end = 0 } = turns.at(-1) ?? {};
  const answered = items.at(-1)?.kind === "agent" && end > 0 && end < workingSince - ENDED_BEFORE_WORK_MS;
  return start > 0 && !answered ? start : workingSince;
}

const statusRow = (chat, tk, id, color, parts) => inColumn(chat, [
  h_flex().w_full().h(tk.size.status).gap(8).items_center().text_size(12).text_color(color).children(parts)]).id(id);

function commandsLeftRow(chat, tk) {
  const left = chat.settledStatus() === chat.status() ? 0 : chat.commandsLeft(), quiet = tk.color.fg3;
  if (!left) return null;
  return statusRow(chat, tk, "pb-chat-left", quiet, [glyph(tk, "terminal", quiet), cutLine(commandsLeftWords(left, tk.text, tk.lang), 12, quiet)]);
}

function awayRow(chat, tk, slate) {
  const words = say(tk.text, slate, { to: updatingTo(chat.addr) });
  const asks = slate === ASKS, row = statusRow(chat, tk, "pb-chat-status", tk.color.fg2, [
    led(asks ? tk.color.wait : tk.color.run, !asks, `slate:${chat.addr}`), cutLine(words, 12, tk.color.fg2).id("pb-chat-slate").tooltip(words)]);
  return asks ? row.cursor_pointer().on_click(onPress(() => chat.openTerminal())) : row;
}

function doingLine({ doing }, slate, tk) {
  const { text: T } = tk, does = doing ? say(T, doing.key, doing.params) : T["doing.working"];
  const line = cutLine(slate ? T[slate] : does, 12, tk.color.fg2).id("pb-chat-doing");
  return slate ? line.tooltip(T[slate]) : line;
}

function workingRow(chat, tk, slate) {
  const { color: c } = tk, { conv, stopping } = chat, since = chat.workingSince;
  const stop = stopping || chat.canStop() ? [iconButton(tk, "pb-chat-stop", { name: "stop", tip: tk.text.stop, press: stopping ? null : (cx) => chat.stop(cx) })] : [];
  return statusRow(chat, tk, "pb-chat-status", c.fg2, [
    led(conv.waiting ? c.fg3 : c.run, !conv.waiting, `turn:${since ?? chat.addr}`), doingLine(conv, slate, tk), ...stop,
    mono(elapsed(Date.now() - begunAt(conv, since ?? Date.now())), 11.5, c.fg3)]);
}

const restartTone = ({ busy, warn }, c) => (busy ? c.run : (warn && c.wait) || c.done);

function restartLine(chat, tk) {
  const { rs } = chat, { color: c } = tk;
  const close = { name: "x", tip: tk.text.remove, over: c.line, press: () => { chat.rs = null; } };
  const line = h_flex().id("pb-chat-restart").w_full().h(tk.size.row).px(12).gap(8).items_center().rounded(tk.size.r).bg(rs.warn ? tint(tk).wait : c.raise)
    .children([div().size(8).flex_none().rounded(4).bg(restartTone(rs, c)), cutLine(rs.text, 12.5, rs.warn ? c.fg : c.fg2),
      rs.open && glyph(tk, "terminal", c.fg3), !rs.busy && iconButton(tk, "pb-chat-restart-x", close)].filter(Boolean));
  if (!rs.open) return line;
  return line.cursor_pointer().hover((look) => look.opacity(0.88)).on_click(onPress(() => { chat.rs = null; chat.openTerminal(); }));
}

export const overBoxMethods = {
  statusRow(tk) {
    const slate = slateWord(this);
    if (AWAY.has(slate)) return awayRow(this, tk, slate);
    if (this.phase !== "ready" || !this.conv) return null;
    return this.busy() === "working" ? workingRow(this, tk, slate) : commandsLeftRow(this, tk);
  },

  restartRow(tk) {
    return this.rs && this.rs.addr === this.addr ? inColumn(this, [restartLine(this, tk)]).pt(8) : null;
  },

  waiting(tk) {
    return queueRows(this, tk);
  },
};
