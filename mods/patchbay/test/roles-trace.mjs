import "./stubs/hooks.mjs";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");

export const ROLES = ["sidebar", "keys", "new", "menu", "settings", "tasks", "brand", "ideas", "finish", "worktrees", "child", "zzz"];
const WINDOW = { dark: true, lang: "en", overlay: "ov1" };
const PROPS = {
  sidebar: { role: "sidebar" },
  keys: { role: "keys" },
  new: { role: "new", ...WINDOW },
  menu: { role: "menu", view: "menu", kind: "session", id: "s", rows: [], items: ["rename"], ...WINDOW },
  settings: { role: "settings", section: "worlds", ...WINDOW },
  tasks: { role: "tasks", ...WINDOW },
  brand: { role: "brand" },
  ideas: { role: "ideas", ...WINDOW },
  finish: { role: "finish", ...WINDOW },
  worktrees: { role: "worktrees", ...WINDOW },
  child: { role: "child", session: { id: "s" }, child: { id: "k", kind: "terminal", address: "t9" } },
  zzz: { role: "zzz" },
};
const TIMER_TARGETS_RECORDED = ["tick", "viewTick", "narrowTick", "settingsRequestTick", "tasksRequestTick", "ideasRequestTick", "historyRequestTick", "gitRequestTick", "tasksStartTick",
  "tasksTick", "sideTick", "ideasActTick", "launchTick", "lookupTick", "ideasWorkRead", "childRead"];

export function traceRole(role) {
  resetHost();
  H.props = PROPS[role];
  const log = [];
  const timers = [];
  let calledByRunningTimer = [];
  const cx = {
    timer: {
      every(ms, f) { const entry = ["every", ms]; log.push(entry); timers.push([entry, f]); return { cancel() {} }; },
      after(ms) { if (timers.running) calledByRunningTimer.push(`after:${ms}`); else log.push(["after", ms]); return { cancel() {} }; },
    },
    spawn() { if (timers.running) calledByRunningTimer.push("spawn"); else log.push(["spawn"]); },
    bind_keys() { log.push(["bind_keys"]); },
    focus_handle: () => ({ focus() {} }),
    notify() {}, stop_propagation() {}, sleep: () => new Promise(() => {}),
  };
  const view = new Patchbay();
  view.init({}, cx);
  const fields = Object.keys(view).sort();
  for (const name of TIMER_TARGETS_RECORDED) view[name] = () => { calledByRunningTimer.push(name); };
  const read = [];
  H.shared = new Proxy(H.shared, { get: (target, key) => { if (typeof key === "string") read.push(key); return target[key]; } });
  timers.running = true;
  for (const [entry, f] of timers) {
    read.length = 0;
    calledByRunningTimer = [];
    f(cx);
    entry.push([...read], calledByRunningTimer);
  }
  return { trace: log, fields, shared: Object.keys(H.shared).sort(), opened: H.opened.length };
}

let tracedOnce = null;
export function trace() {
  if (tracedOnce) return tracedOnce;
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 10, 15, 12) });
  try {
    const roles = {};
    for (const role of ROLES) roles[role] = traceRole(role);
    const surface = Object.getOwnPropertyNames(Patchbay.prototype).filter((n) => n !== "constructor").sort();
    tracedOnce = { roles, surface };
  } finally { mock.timers.reset(); }
  return tracedOnce;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(trace(), null, 1));
