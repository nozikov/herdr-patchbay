import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say, elapsed, subsCount } from "../phrases.js";
import { modelName } from "../agent.js";
import { rBox } from "./look.js";
import { led } from "./led.js";
import { cutLine, glyph, inMiddle, mono, onPress, spring, words } from "./blocks.js";

const isRunning = (task) => task.status === "running";
const took = ({ startedAt, endedAt }) => (startedAt && endedAt ? elapsed(endedAt - startedAt) : null);

const LOOK = {
  running: { mark: (tk, id) => led(tk.color.run, true, `task:${id}`), title: "fg", time: (task, _T, now) => (task.startedAt ? elapsed(now - task.startedAt) : "") },
  failed: { mark: (tk) => glyph(tk, "x", tk.color.wait), title: "fg2", loud: true, time: (_task, T) => T["subs.failed"] },
  done: { mark: (tk) => glyph(tk, "check", tk.color.done), title: "fg2", time: (task, T) => (took(task) ? say(T, "subs.doneAt", { time: took(task) }) : "") },
};
const lookOf = (task) => LOOK[task.status] ?? LOOK.done;

const markCell = (tk, look, id) => inMiddle(div().size(tk.size.icon)).child(look.mark(tk, id));

function under(task, T) {
  const doing = task.activity ? say(T, task.activity.key, task.activity.params) : task.type;
  return [modelName(task.model), doing].filter(Boolean).join(" · ") || " ";
}

function taskRow(task, tk, now) {
  const { color: c, text: T } = tk, look = lookOf(task);
  const top = h_flex().w_full().gap(8).items_center().children([
    cutLine(task.title || task.type || "…", 12.5, c[look.title]).font_weight(500),
    words(look.time(task, T, now), 11, look.loud ? c.wait : c.fg3)]);
  return h_flex().id(`pb-sub-${task.id}`).w_full().h(tk.size.row2).px(8).gap(8).items_center()
    .children([markCell(tk, look, task.id), v_flex().flex_1().min_w(0).children([top, div().w_full().truncate().text_size(12).text_color(c.fg3).child(under(task, T))])]);
}

function toggle(chat, key) {
  chat.subOpen ??= new Set();
  if (!chat.subOpen.delete(key)) chat.subOpen.add(key);
  if (chat.pinned) chat.stick = true;
}

function head(chat, tk, { running, ended, key, open }) {
  const { color: c, text: T } = tk;
  const free = chat.busy() === "background" ? [div().min_w(0).truncate().text_size(11).text_color(c.fg3).child(T["subs.free"])] : [];
  return h_flex().id("pb-subs-head").w_full().h(tk.size.row).px(8).gap(8).items_center().rounded(rBox(tk)).cursor_pointer()
    .hover((look) => look.opacity(0.88)).on_click(onPress(() => toggle(chat, key)))
    .children([
      markCell(tk, running.length ? LOOK.running : LOOK.done, running[0]?.id),
      words(T["subs.title"], 12.5, c.fg).font_weight(600),
      mono(subsCount(running.length, ended.length, T, tk.lang), 11, running.length ? c.run : c.fg3).font_weight(600),
      spring(), ...free, glyph(tk, open ? "chevron-down" : "chevron-right", c.fg3)]);
}

export function subStrip(chat, tk) {
  const tasks = chat.subagents();
  if (!tasks.length) return null;
  const running = tasks.filter(isRunning), ended = tasks.filter((task) => !isRunning(task));
  const key = chat.subKey(), open = Boolean(chat.subOpen?.has(key)), now = Date.now();
  const strip = v_flex().id("pb-subs").flex_none().w_full().mb(8).rounded(rBox(tk)).bg(tk.color.raise)
    .child(head(chat, tk, { running, ended, key, open }));
  return open ? strip.child(v_flex().w_full().pb(4).children([...running, ...ended].map((task) => taskRow(task, tk, now)))) : strip;
}
