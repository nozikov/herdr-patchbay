export const NODE = Symbol("node");
const hang = () => new Promise(() => {});
const defaults = () => ({
  markdown: [], ids: [], shared: {}, keyDown: [], runs: [], layout: null,
  exec: async () => ({ code: 1 }), execs: [], files: {}, reads: [], editors: [], sets: [],
  theme: {}, settings: {}, spaces: [], panes: [], focused: null, window: null,
  nextCommand: async () => {}, watchFolder: async () => {}, timers: [], record: false,
});
export const state = defaults();
export const reset = () => { Object.assign(state, defaults()); };

function unwrap(x) {
  if (x?.[NODE]) return x[NODE];
  return Array.isArray(x) ? x.map(unwrap) : x;
}
const el = (kind = "div", args = []) => {
  const node = { kind, args, id: null, calls: [] };
  const self = new Proxy(function () {}, {
    get(_t, k) {
      if (k === NODE) return node;
      return (...a) => {
        if (k === "when") { if (a[0]) a[1](self); return self; }
        if (k === "id") { state.ids.push(a[0]); node.id = a[0]; }
        if (k === "on_key_down") state.keyDown.push(a[0]);
        if (k === "children" && !Array.isArray(a[0])) throw new Error("children wants an array");
        if (state.record) node.calls.push([k, a.map(unwrap)]);
        return self;
      };
    },
  });
  return self;
};
export const nodeOf = (element) => element[NODE];
export class View {}
export const div = () => el("div"), v_flex = () => el("v_flex"), h_flex = () => el("h_flex"), svg = (path) => el("svg", [path]);
export const Editor = { new: () => el("editor") };
export const EditorState = { new: (options) => {
  const editor = { options, released: 0, release() { this.released++; }, set_selected_range(r) { this.selected = r; } };
  state.editors.push(editor);
  return editor;
} };
export const TextView = { markdown: (id, text) => { state.markdown.push(text); return el("markdown", [text]); } };
export const spaces = () => state.spaces, panes = () => state.panes, focused = () => state.focused;
export const exec = (...a) => { state.execs.push(a); return state.exec(...a); };
export const readTextFile = async (path, options) => {
  state.reads.push([path, options]);
  const value = state.files[path];
  if (value instanceof Error) throw value;
  return value === undefined ? null : value;
};
export const watchFolder = (...a) => state.watchFolder(...a);
export const theme = () => state.theme, settings = () => state.settings, window = () => state.window;
export const shared = (k) => state.shared[k] ?? null;
export const setShared = (k, v) => { state.sets.push([k, v]); state.shared[k] = v; };
export const nextCommand = () => state.nextCommand();
export const layout = () => state.layout, home = () => "/Users/me", appHome = () => "/nowhere";
export const run = (name, args) => { state.runs.push([name, args]); };

export function fakeCx() {
  state.timers = [];
  const handle = { focused: 0, focus() { this.focused++; } };
  const cx = {
    pending: [], notified: 0, opened: [], clipboard: [], timerFns: [], sleeps: [],
    spawn(fn) { this.pending.push(fn(this)); },
    timer: {
      every: (ms, f) => { state.timers.push(["every", ms]); cx.timerFns.push(f); },
      after: (ms, f) => { state.timers.push(["after", ms]); cx.timerFns.push(f); },
    },
    notify() { this.notified++; },
    sleep(ms) { this.sleeps.push(ms); return hang(); },
    open_url(url) { this.opened.push(url); },
    write_to_clipboard(text) { this.clipboard.push(text); },
    focus_handle: () => handle,
    stop_propagation() {},
  };
  return cx;
}
const EVENT_LOOP_TURNS_FOR_THE_LONGEST_STAND_IN_CHAIN = 8;
export async function settle() {
  for (let i = 0; i < EVENT_LOOP_TURNS_FOR_THE_LONGEST_STAND_IN_CHAIN; i++) await new Promise((r) => setImmediate(r));
}
