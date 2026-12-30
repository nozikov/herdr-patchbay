import { v_flex } from "gpui-base";
import { say, elapsed, subsCount } from "../phrases.js";
import { modelName } from "../agent.js";
import { led } from "./led.js";
import { glyph, words } from "./blocks.js";
import { quietStrip, stripHead, stripRow } from "./quiet-strip.js";

const isRunning = (task) => task.status === "running";
const took = ({ startedAt, endedAt }) => (startedAt && endedAt ? elapsed(endedAt - startedAt) : null);

const LOOK = {
  running: { mark: (tk, id) => led(tk.color.run, true, `task:${id}`), title: "fg", time: (task, _T, now) => (task.startedAt ? elapsed(now - task.startedAt) : "") },
  failed: { mark: (tk) => glyph(tk, "x", tk.color.wait), title: "fg2", loud: true, time: (_task, T) => T["subs.failed"] },
  done: { mark: (tk) => glyph(tk, "check", tk.color.done), title: "fg2", time: (task, T) => (took(task) ? say(T, "subs.doneAt", { time: took(task) }) : "") },
};
const lookOf = (task) => LOOK[task.status] ?? LOOK.done;

function under(task, T) {
  const doing = task.activity ? say(T, task.activity.key, task.activity.params) : task.type;
  return [modelName(task.model), doing].filter(Boolean).join(" · ") || " ";
}

function taskRow(task, tk, now) {
  const { color: c, text: T } = tk, look = lookOf(task);
  return stripRow(tk, `pb-sub-${task.id}`, { mark: look.mark(tk, task.id), title: task.title || task.type || "…", ink: c[look.title],
    time: words(look.time(task, T, now), 11, look.loud ? c.wait : c.fg3), under: under(task, T) });
}

function toggle(chat, key) {
  chat.subOpen ??= new Set();
  if (!chat.subOpen.delete(key)) chat.subOpen.add(key);
  if (chat.pinned) chat.stick = true;
}

function head(chat, tk, { running, ended, key, open }) {
  const T = tk.text;
  return stripHead(tk, "pb-subs-head", { mark: (running.length ? LOOK.running : LOOK.done).mark(tk, running[0]?.id), title: T["subs.title"],
    count: subsCount(running.length, ended.length, T, tk.lang), busy: running.length > 0, note: chat.busy() === "background" ? T["subs.free"] : null,
    open, press: () => toggle(chat, key) });
}

export function subStrip(chat, tk) {
  const tasks = chat.subagents();
  if (!tasks.length) return null;
  const running = tasks.filter(isRunning), ended = tasks.filter((task) => !isRunning(task));
  const key = chat.subKey(), open = Boolean(chat.subOpen?.has(key)), now = Date.now();
  const strip = quietStrip(tk, "pb-subs", head(chat, tk, { running, ended, key, open }));
  return open ? strip.child(v_flex().w_full().pb(4).children([...running, ...ended].map((task) => taskRow(task, tk, now)))) : strip;
}
