export const state = { shared: {}, closed: [], handlers: [], props: {} };
export function resetHost(over = {}) {
  Object.assign(state, { shared: {}, closed: [], handlers: [], props: {} }, over);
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
export const div = (...a) => el("div", a), svg = (...a) => el("svg", a), h_flex = (...a) => el("h_flex", a), v_flex = (...a) => el("v_flex", a);
export const props = () => state.props;
export const setShared = (k, v) => { state.shared[k] = v; };
export const closeOverlay = (id) => { state.closed.push(id); };
