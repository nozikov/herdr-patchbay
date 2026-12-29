import { METHODS } from "./assets.mjs";
import { M, set, scaled, ignored } from "./style.mjs";

export const NODE = Symbol("node");
let serial = 0;
export class Node {
  constructor(kind) {
    this.kind = kind;
    this.css = new Map();
    this.kids = [];
    this.id = null;
    this.ellipsis = false;
    this.hovers = [];
    this.extra = {};
    this.n = serial++;
  }
}

export function addChild(node, x) {
  if (typeof x === "string" || typeof x === "number") { node.kids.push({ text: String(x) }); return; }
  if (x == null || typeof x !== "function" || !x[NODE]) throw new Error(`child wants an element or a text, got ${String(x)}`);
  node.kids.push(x[NODE]);
}

const ANCHOR_SIDES = { top_left: { top: "100%", left: "0" }, top_right: { top: "100%", right: "0" },
  bottom_left: { bottom: "100%", left: "0" }, bottom_right: { bottom: "100%", right: "0" } };

const NOT_CSS_METHODS = new Map([
  ["when", (_node, p, a) => (a[0] ? a[1](p) : p)],
  ["when_some", (_node, p, a) => (a[0] != null ? a[1](p, a[0]) : p)],
  ["id", (node, p, a) => { node.id = String(a[0]); return p; }],
  ["hover", (node, p, a) => { node.hovers.push(a[0]); return p; }],
  ["child", (node, p, a) => { addChild(node, a[0]); return p; }],
  ["children", (node, p, a) => {
    if (!Array.isArray(a[0])) throw new Error("children wants an array");
    for (const x of a[0]) addChild(node, x);
    return p;
  }],
  ["highlight_range", (node, p, a) => { (node.extra.lights ??= []).push(a); return p; }],
  ["anchor", (node, p, a) => { node.anchor = a[0]; return p; }],
  ["content", (node, p, a) => {
    addChild(node, a[0]);
    set(a[0][NODE], { position: "absolute", ...(ANCHOR_SIDES[node.anchor] ?? ANCHOR_SIDES.top_left), "z-index": "10" });
    return p;
  }],
  ["frames", (node, p, a) => { node.kids = [{ text: String(a[0]?.[0] ?? "") }]; return p; }],
]);

function call(node, p, k, a) {
  const notCss = NOT_CSS_METHODS.get(k);
  if (notCss) return notCss(node, p, a);
  if (M[k]) { M[k](node, ...a); return p; }
  const scale = scaled(k);
  if (scale) { scale(node); return p; }
  if (ignored(k)) return p;
  throw new Error(`preview stub: ${k} is in gpui-kit.d.ts but has no mapping (add one in tools/preview/dom/style.mjs)`);
}

const proxies = new WeakMap();
export function wrap(node) {
  if (proxies.has(node)) return proxies.get(node);
  const p = new Proxy(function () {}, {
    get(_t, k) {
      if (k === NODE) return node;
      if (typeof k !== "string" || k === "then") return undefined;
      if (!METHODS.has(k)) throw new Error(`gpui-kit has no element method ${k}`);
      return (...a) => call(node, p, k, a);
    },
  });
  proxies.set(node, p);
  return p;
}
export const make = (kind, css = {}) => { const n = new Node(kind); set(n, css); return wrap(n); };
export const nodeOf = (el) => el?.[NODE] ?? null;

export class View {}
export const div = () => make("div");
export const h_flex = () => make("div", { display: "flex", "flex-direction": "row", "align-items": "center" });
export const v_flex = () => make("div", { display: "flex", "flex-direction": "column" });
export const svg = (path) => { const el = make("svg"); el[NODE].extra.path = path; return el; };
export const image = (path) => { const el = make("image"); el[NODE].extra.path = path; return el; };
