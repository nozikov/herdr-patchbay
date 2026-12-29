import { state } from "./stubs/ui.mjs";

const isCx = (x) => typeof x?.stop_propagation === "function";
export const handlers = (log) => new Proxy({}, { get: (_t, k) => (...a) => { log.push([k, ...a.filter((x) => !isCx(x))]); } });
const VIRTUAL_ROW_KEY = "item-key";
const EVENT = { key: "a", x: 3, y: 4 };
const ESCAPE_AND_A = [["key-escape", { key: "escape" }], ["key-a", { key: "a" }]];

const ELEMENT = "<el>";
const isElement = (x) => typeof x === "function";
export function plain(x) {
  if (isElement(x)) return ELEMENT;
  return Array.isArray(x) ? x.map(plain) : x;
}

export function callAll(log, keyEvents = ESCAPE_AND_A, callActions = false) {
  const out = [];
  const call = (id, kind, fn, ...args) => {
    log.length = 0;
    const cx = { stopped: 0, stop_propagation() { cx.stopped++; }, notify() {}, spawn: (f) => f(cx) };
    let threw = null;
    try { fn(...args, cx); } catch (e) { threw = e.message; }
    out.push([id, kind, JSON.stringify(log), cx.stopped, threw]);
  };
  for (const id of new Set(state.ids)) {
    if (state.clicks[id]) call(id, "click", state.clicks[id], EVENT);
    for (const b of ["left", "right"]) if (state.mouse[id]?.[b]) call(id, `mouse-${b}`, state.mouse[id][b], EVENT);
    const on = state.on[id] ?? {};
    if (on.on_hover) { call(id, "hover-on", on.on_hover, true); call(id, "hover-off", on.on_hover, false); }
    if (on.on_mouse_move) call(id, "move", on.on_mouse_move, EVENT);
    if (on.on_mouse_up) call(id, "up", on.on_mouse_up, EVENT);
  }
  for (const [id, fn] of Object.entries(state.itemClicks ?? {})) call(id, "item", fn, VIRTUAL_ROW_KEY);
  state.keyDown.forEach((fn, i) => { for (const [kind, e] of keyEvents) call(`key#${i}`, kind, fn, e); });
  if (callActions) for (const name of Object.keys(state.actions).sort()) call(`action:${name}`, "action", state.actions[name], {});
  return out;
}
