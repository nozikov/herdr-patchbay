export const state = { shared: {}, focused: null, runs: [] };
export function resetHost(over = {}) {
  Object.assign(state, { shared: {}, focused: null, runs: [], overlays: [], closed: [], props: {}, handlers: [], spaces: [], panes: [], layout: null, window: null, settings: { zoom: 1 }, terminals: [], execs: [], reply: null, commands: [], files: {}, home: "/Users/a" }, over);
}
resetHost();

const NODE = Symbol("node");
const el = (k, a = []) => {
  const node = { k, a, c: [] };
  const proxy = new Proxy(function () {}, {
    get: (_t, m) => {
      if (m === NODE) return node;
      return (...args) => {
        node.c.push([m, ...args]);
        if (m === "when") return args[0] ? args[1](proxy) : proxy;
        return proxy;
      };
    },
  });
  return proxy;
};
export function tree(x, path = "root") {
  const node = typeof x === "function" ? x[NODE] : undefined;
  if (!node) return Array.isArray(x) ? x.map((y, i) => tree(y, `${path}.${i}`)) : x;
  const arg = (v, at, m, args) => {
    if (typeof v !== "function" || v[NODE]) return tree(v, at);
    state.handlers.push([at, m, args.filter((y) => typeof y !== "function"), v]);
    return "<fn>";
  };
  return {
    k: node.k,
    a: node.a.map((v, i) => arg(v, `${path}.a${i}`, node.k, node.a)),
    c: node.c.map(([m, ...args], i) => [m, ...args.map((v, j) => arg(v, `${path}.${i}.${j}`, m, args))]),
  };
}
export const hoverStyle = () => el("style");
export class View {}
export const div = (...a) => el("div", a), svg = (...a) => el("svg", a), image = (...a) => el("image", a), h_flex = (...a) => el("h_flex", a), v_flex = (...a) => el("v_flex", a);
export const spaces = () => state.spaces ?? [], panes = () => state.panes ?? [], layout = () => state.layout ?? null;
export const window = () => state.window ?? null, settings = () => state.settings ?? { zoom: 1 };
export const openOverlay = (spec) => { (state.overlays ??= []).push(spec); return `o${state.overlays.length}`; };
export const closeOverlay = (id) => { (state.closed ??= []).push(id); return null; };
export const props = () => state.props ?? {};
export const knownAgents = () => (state.knownAgents ? state.knownAgents() : Promise.resolve([]));
export const agents = () => state.agents ?? [], keys = () => state.keys ?? [];
export const ScrollHandle = { new: () => ({ revealed: [], scroll_to_item(i) { this.revealed.push(i); }, release: () => true }) };
export const shared = (k) => state.shared?.[k] ?? null, setShared = (k, v) => { state.shared[k] = v; }, focused = () => state.focused;
export const run = (name, args) => { state.runs.push([name, args]); };
export const terminals = () => state.terminals ?? [], home = () => state.home;
export const exec = async (command, args) => { state.execs.push([command, args]); return state.reply ? state.reply(command, args) : { stdout: "", stderr: "", code: 0 }; };
export const checking = () => state.checking ?? false;
export const appHome = () => "/app", notify = (n) => { (state.notices ??= []).push(n); return "n"; };
export const readTextFile = async (path) => state.files?.[path] ?? null;
export const nextCommand = () => (state.commands?.length ? Promise.resolve(state.commands.shift()) : new Promise(() => {}));
export const writeTextFile = async (path, text, expected) => {
  const now = state.files?.[path] ?? null;
  if (now !== expected) throw new Error("stale");
  (state.files ??= {})[path] = text;
  return null;
};
