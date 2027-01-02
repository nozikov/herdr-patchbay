import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { cutLine, iconButton, words } from "./blocks.js";
import { actOf, quietLine } from "./quiet-line.js";

const TIP_MAX = 600;
const WAITS_FOR = { draft: "waitsDraft", asks: "told.waitsAsks", unseen: "told.waitsUnseen" };
const firstLine = (text) => text.split("\n").find((line) => line.trim()) ?? "";
const byWhom = (T, key, { by }) => (by === null ? T[key] : say(T, `${key}By`, { name: by }));

const cancelledRow = (chat, tk, one) => quietLine(`pb-told-${one.key}`, byWhom(tk.text, "told.cancelled", one), [
  actOf(tk)(`pb-told-undo-${one.key}`, tk.text.undo, (cx) => chat.pressTold("retell", one, cx))], tk);

function waitingRow(chat, tk, one) {
  const { color: c, text: T } = tk;
  return h_flex().id(`pb-told-${one.key}`).w_full().h(tk.size.row).pl(8).pr(4).gap(8).items_center().rounded(tk.size.r).bg(c.raise).children([
    words(byWhom(T, "told.from", one), 12.5, c.fg3),
    cutLine(firstLine(one.text), 12.5, c.fg2).id(`pb-told-text-${one.key}`).tooltip(one.text.slice(0, TIP_MAX)),
    words(T[WAITS_FOR[one.why] ?? WAITS_FOR.unseen], 12, c.fg3),
    actOf(tk)(`pb-told-term-${one.key}`, T.openTerminal, () => chat.openTerminal()),
    iconButton(tk, `pb-told-x-${one.key}`, { name: "x", tip: T["told.dontSend"], over: c.line, press: (cx) => chat.pressTold("untell", one, cx) }),
  ]);
}

export function toldWaiting(chat, tk) {
  const waiting = chat.toldWaiting ?? [];
  if (!waiting.length) return null;
  return v_flex().w_full().gap(4).pb(8).children(waiting.map((one) => (one.cancelled ? cancelledRow : waitingRow)(chat, tk, one)));
}
