export const state = { shared: {}, closed: [], handlers: [], props: {}, execs: [], scrolled: [], offset: 0 };
export function resetHost(over = {}) {
  Object.assign(state, { shared: {}, closed: [], handlers: [], props: {}, execs: [], scrolled: [], offset: 0, exec: async () => ({ code: 0, stdout: "" }) }, over);
}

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

export function tree(x) {
  const node = typeof x === "function" ? x[NODE] : undefined;
  if (!node) return Array.isArray(x) ? x.map((y) => tree(y)) : x;
  const arg = (v) => {
    if (typeof v !== "function" || v[NODE]) return tree(v);
    state.handlers.push(v);
    return "<fn>";
  };
  return { k: node.k, a: node.a.map(arg), c: node.c.map(([m, ...args]) => [m, ...args.map(arg)]) };
}

export class View {}
export const div = (...a) => el("div", a), svg = (...a) => el("svg", a), image = (...a) => el("image", a), h_flex = (...a) => el("h_flex", a), v_flex = (...a) => el("v_flex", a);
export const props = () => state.props;
export const setShared = (k, v) => { state.shared[k] = v; };
export const closeOverlay = (id) => { state.closed.push(id); };
export const Scrollbar = { vertical: (...a) => el("scrollbar", a) };
const SEEN_H = 480;
function placed(sizes) {
  if (state.wanted === undefined) return;
  const top = sizes.slice(0, state.wanted).reduce((a, h) => a + h, 0), bottom = top + sizes[state.wanted];
  if (top < state.offset) state.offset = top;
  else if (bottom > state.offset + SEEN_H) state.offset = bottom - SEEN_H;
  delete state.wanted;
}
export const v_virtual_list = (id, count, sizes, key, render) => placed(sizes) ?? el("list", [id, count, sizes, render({ start: 0, end: Math.min(count, state.seen ?? 3) })]);
export const VirtualListScrollHandle = { new: () => ({ offset: () => ({ x: 0, y: state.offset }), viewport_size: () => ({ width: 1000, height: SEEN_H }),
  scroll_to_item: (n) => { state.scrolled.push(n); state.wanted = n; }, release: () => { state.released = true; return true; } }) };
export const appHome = () => "/nowhere";
export const exec = (...a) => { state.execs.push(a); return state.exec(...a); };
