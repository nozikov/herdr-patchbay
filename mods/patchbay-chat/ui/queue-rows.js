import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { slateHolds } from "../chat/slate-watch.js";
import { queuedPictures } from "./pictures.js";
import { tint } from "./look.js";
import { cutLine, iconButton, onPress, words } from "./blocks.js";
import { actOf, quietLine } from "./quiet-line.js";
import { BAR_ROOM, scrollBox } from "./scroll-box.js";

const TIP_MAX = 600, WHY_MAX = 120, UNSENT_WORDS_MAX_H = 90, STATE_MAX_W = 240;

const refusedBecause = (m, T) => say(T, "sendFailed", { why: String(m.failed).split("\n")[0].slice(0, WHY_MAX) });

function unsentWord(m, T) {
  if (m.boxed) return T.leftInBox;
  if (m.doubt) return T.maybeSent;
  return m.raw ? T.notSent : refusedBecause(m, T);
}

function stateWord(m, T) {
  if (m.sending) return m.busy ? T.sendingBusy : T.sending;
  if (m.boxed || m.failed) return unsentWord(m, T);
  if (m.stopped) return m.fromBox ? T.waitsYou : T.stopped;
  return m.drafted ? T.waitsDraft : T.queued;
}

function stateTip(m, T) {
  if (m.busy) return T.sendingBusyTip;
  if (m.boxed) return T.leftInBoxTip;
  if (m.doubt) return T.maybeSentTip;
  return m.raw ? String(m.failed).slice(0, TIP_MAX) : stateWord(m, T);
}

const allWords = ({ text, files }) => [String(text ?? "").trim(), files.map(({ name }) => name).join(", ")].filter(Boolean).join("\n");
const firstLine = (m) => allWords(m).split("\n").find((line) => line.trim());

const aside = (chat, m, tk) => iconButton(tk, `pb-q-x-${m.id}`, { name: "x", tip: tk.text.remove, over: tk.color.line, press: () => chat.setAside(m) });

const oneRow = (tk, m) => h_flex().id(`pb-q-${m.id}`).w_full().h(tk.size.row).pl(8).pr(4).gap(8).items_center().rounded(tk.size.r).bg(tk.color.raise);

const removedRow = (chat, m, tk) => quietLine(`pb-q-${m.id}`, say(tk.text, "removedMsg", { words: firstLine(m) }), [
  actOf(tk)(`pb-q-undo-${m.id}`, tk.text.undo, () => chat.bringBackRow(m))], tk);

const openTerminal = (chat, m, tk) => actOf(tk)(`pb-q-term-${m.id}`, tk.text.openTerminal, () => chat.openTerminal());

function wayOut(chat, m, tk) {
  if (m.boxed) return openTerminal(chat, m, tk);
  return actOf(tk)(`pb-q-retry-${m.id}`, m.doubt ? tk.text.sendAgain : tk.text.retry, () => chat.retry(m, true));
}

function unsentCard(chat, m, tk) {
  const { color: c, text: T } = tk;
  const said = scrollBox(`pb-q-words-${m.id}`, UNSENT_WORDS_MAX_H, div().pr(BAR_ROOM).text_size(12.5).text_color(c.fg).child(allWords(m)));
  const acts = [cutLine(stateWord(m, T), 12, c.wait).id(`pb-q-why-${m.id}`).tooltip(stateTip(m, T)), wayOut(chat, m, tk),
    actOf(tk)(`pb-q-edit-${m.id}`, T.toBox, (cx) => chat.editQueued(m, cx)), aside(chat, m, tk)];
  return v_flex().id(`pb-q-${m.id}`).w_full().pl(8).pr(4).py(4).gap(4).rounded(tk.size.r).bg(tint(tk).wait)
    .children([said, h_flex().w_full().gap(4).items_center().children([...queuedPictures(chat, tk, m.files), ...acts])]);
}

function editableWords(chat, m, tk) {
  const line = cutLine(firstLine(m), 12.5, tk.color.fg2).id(`pb-q-edit-${m.id}`);
  if (m.sending) return line.tooltip(allWords(m).slice(0, TIP_MAX));
  return line.tooltip(tk.text.editQueued).cursor_pointer().hover((look) => look.text_color(tk.color.fg)).on_click(onPress((cx) => chat.editQueued(m, cx)));
}

function waitingRow(chat, m, tk, blocked) {
  const { color: c, text: T } = tk;
  const row = oneRow(tk, m).children([...queuedPictures(chat, tk, m.files), editableWords(chat, m, tk),
    words(stateWord(m, T), 12, c.fg3).id(`pb-q-why-${m.id}`).max_w(STATE_MAX_W).truncate().tooltip(stateTip(m, T))]);
  if (m.sending) return row;
  if (m.drafted) return row.children([openTerminal(chat, m, tk), aside(chat, m, tk)]);
  const now = blocked ? [] : [actOf(tk)(`pb-q-now-${m.id}`, T.sendNow, (cx) => chat.sendNow(m, cx))];
  return row.children([...now, aside(chat, m, tk)]);
}

function queueRow(chat, m, tk, blocked) {
  if (m.removed) return removedRow(chat, m, tk);
  return m.failed ? unsentCard(chat, m, tk) : waitingRow(chat, m, tk, blocked);
}

export function queueRows(chat, tk) {
  const queue = chat.queues.get(chat.addr) ?? [];
  if (!queue.length) return null;
  const blocked = chat.status() === "blocked" || slateHolds(chat.addr);
  return v_flex().w_full().gap(4).pb(8).children(queue.map((m) => queueRow(chat, m, tk, blocked)));
}
