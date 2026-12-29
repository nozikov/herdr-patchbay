import { NODE, make, addChild } from "./node.mjs";

function textState(o = {}) {
  const handlers = {};
  let value = o.value ?? "";
  return { placeholder: o.placeholder ?? "", value: () => value, set_value(v) { value = typeof v === "string" ? v : v?.text ?? ""; },
    replace(v) { value = v; }, content: () => ({ text: value, tokens: [] }), tokens: () => [],
    on(ev, f) { (handlers[ev] ??= []).push(f); return true; }, focus() {}, release() { return true; },
    set_min() {}, set_max() {}, set_step() {}, set_masked() {}, set_loading() {}, set_rows(r) { this.rows = r; },
    set_auto_grow(min, max) { this.rows = min; this.maxRows = max; }, set_soft_wrap() {}, set_selected_range() {},
    replace_with_token() {}, replace_range_with_token() {}, rows: o.rows ?? null };
}
export const InputState = { new: (o) => textState(o) };
export const TextareaState = { new: (o) => textState(o) };
export const Input = { new: (state) => { const el = make("input", { display: "flex", "align-items": "center", overflow: "hidden" }); el[NODE].extra.state = state; return el; } };
export const NumberInput = Input;
export const Popup = { new: (id, trigger) => { const el = make("div", { position: "relative", display: "flex", "flex-shrink": "0" }); el[NODE].id = String(id); addChild(el[NODE], trigger); return el; } };
export const Textarea = { new: (state) => { const el = make("textarea", { overflow: "hidden" }); el[NODE].extra.state = state; return el; } };
export const EditorState = { new: (o = {}) => ({ ...o, value: () => o.value ?? "", set_value(v) { o.value = v; }, on() { return true; }, release() { return true; } }) };
export const Editor = { new: (state) => { const el = make("editor", { overflow: "hidden" }); el[NODE].extra.state = state; return el; } };
export const TextView = {
  markdown: (id, text) => { const el = make("markdown"); el[NODE].id = String(id); el[NODE].extra.text = text; return el; },
  html: (id, html) => { const el = make("html"); el[NODE].id = String(id); el[NODE].extra.html = html; return el; },
};
export const VirtualListScrollHandle = { new: () => ({ bottom: false, release() { return true; }, scroll_to_item() {},
  scroll_to_bottom() { this.bottom = true; } }) };
export const ScrollHandle = VirtualListScrollHandle;
function wholeVirtualList(dir, [id, count, sizes, , render]) {
  const el = make("div", { display: "flex", "flex-direction": dir, overflow: "hidden" });
  el[NODE].id = String(id);
  const items = render({ start: 0, end: count }, makeCx());
  items.forEach((item, i) => {
    const s = Array.isArray(sizes) ? sizes[i] : sizes;
    const box = make("div", { flex: "none", [dir === "column" ? "height" : "width"]: `${s}px` });
    addChild(box[NODE], item);
    el[NODE].kids.push(box[NODE]);
  });
  return el;
}
export const v_virtual_list = (...a) => wholeVirtualList("column", a);
export const h_virtual_list = (...a) => wholeVirtualList("row", a);
const autohiddenBar = () => make("div", { display: "none" });
export const Scrollbar = { new: autohiddenBar, vertical: autohiddenBar, horizontal: autohiddenBar };

export function makeCx() {
  const cx = { notify() {}, stop_propagation() {}, prevent_default() {}, spawn() {}, timer: { every() {}, after() {}, once() {} },
    focus_handle: () => ({ focus() {}, is_focused: () => false, release() {} }), refresh() {}, window: { line_height: () => 21, rem_size: () => 16 } };
  return new Proxy(cx, { get: (t, k) => (k in t ? t[k] : () => null) });
}
