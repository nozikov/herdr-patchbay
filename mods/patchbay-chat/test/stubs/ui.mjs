export const state = { inRenderer: false, hits: [], hc: null, agents: [] };
const isHandler = (name) => /^on(_|$)/.test(name);
const isElementHandler = (name) => /^on_/.test(name);
function record(name, args) {
  if (isHandler(name)) {
    if (isElementHandler(name) && state.inRenderer) state.hits.push(name);
    if (state.capture && !state.inRenderer) (state.handlers ??= []).push([name, ...args]);
  }
  if (state.trace && name === "id") state.trace.push(`#${args[0]}`);
  if (state.trace && name === "child" && typeof args[0] === "string") state.trace.push(args[0]);
  if (state.bgs && name === "bg") state.bgs.push(args[0]);
  if (state.calls) state.calls.push([name, ...args]);
}
const chainable = () => new Proxy(function () {}, {
  get(_t, k) {
    return (...a) => {
      record(String(k), a);
      if (k === "when") return a[0] ? a[1](chainable()) : chainable();
      return chainable();
    };
  },
});
export class View {}
export const div = chainable, svg = chainable, image = chainable, v_flex = chainable, h_flex = chainable, Textarea = { new: chainable }, Input = { new: chainable }, TextareaState = { new: chainable };
export const InputState = { new: () => {
  let value = "";
  const on = {};
  return { value: () => value, set_value(v) { value = v; }, focus() { state.focusedField = "input"; }, release() {}, on(event, fn) { on[event] = fn; return true; },
    type(v, cx) { value = v; on.change?.({}, cx); }, submit(e, cx) { on.submit?.(e, cx); } };
} };
export const Scrollbar = { vertical: chainable }, VirtualListScrollHandle = { new: chainable }, TextView = { markdown: chainable }, v_virtual_list = chainable;
export const focused = () => state.focused ?? null, hc = async (args) => (state.hc ? state.hc(args) : {}), exec = async (...a) => (state.exec ? state.exec(...a) : {}), shared = (k) => state.shared?.[k] ?? null, setShared = (k, v) => { (state.sets ??= []).push([k, v]); if (state.shared) state.shared[k] = v; };
export const watchFolder = async (dir) => (state.watchFolder ? state.watchFolder(dir) : undefined), nextCommand = async () => {}, appHome = () => state.appHome ?? "/nowhere", home = () => state.home ?? "/h", layout = () => state.layout ?? null;
export const writeTextFile = async (...a) => (state.writeTextFile ? state.writeTextFile(...a) : null);
export const settings = () => state.settings ?? {};
export const pickFiles = async (o) => (state.pickFiles ? state.pickFiles(o) : null);
export const openOverlay = (spec) => { (state.overlays ??= []).push(spec); return null; }, closeOverlay = () => {}, props = () => state.props ?? {}, run = (name, args) => { (state.runs ??= []).push([name, args]); };
export const agents = () => state.agents, terminals = () => state.terminals ?? [], panes = () => [], spaces = () => [];
