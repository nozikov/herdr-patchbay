export const state = {};
export function resetHost(over = {}) {
  Object.assign(state, { shared: {}, runs: [], handlers: [], panes: [], props: {}, home: "/home/me" }, over);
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
export const div = (...a) => el("div", a), svg = (...a) => el("svg", a), image = (...a) => el("image", a), h_flex = (...a) => el("h_flex", a);
export const panes = () => state.panes, props = () => state.props, home = () => state.home;
export const shared = (k) => state.shared?.[k] ?? null, setShared = (k, v) => { state.shared[k] = v; };
export const run = (name, args) => { state.runs.push([name, args]); };
