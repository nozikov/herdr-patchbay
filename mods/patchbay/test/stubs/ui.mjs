import { statSync, readFileSync, unlinkSync } from "node:fs";
import * as fsp from "node:fs/promises";

const DTS = readFileSync(new URL("../../gpui-kit.d.ts", import.meta.url), "utf8");
export const METHODS = new Set([...DTS.matchAll(/^\s+(\w+)(?:<[^>]*>)?\(/gm)].map((m) => m[1]));

export const state = {};
export function reset() {
  Object.assign(state, { ids: [], attached: [], texts: [], clicks: {}, itemClicks: {}, mouse: {}, svgs: [], images: [], keyDown: [], hovers: [], actions: {}, calls: [], on: {}, markdown: [] });
}
reset();
let insideItemRenderer = false;
const idOf = new WeakMap();
const attach = (child) => { if (idOf.get(child) != null) state.attached.push(idOf.get(child)); };
const el = (id = null) => { const p = new Proxy(function () {}, {
  get(_t, k) {
    if (typeof k !== "string" || k === "then") return undefined;
    if (!METHODS.has(k)) throw new Error(`gpui-kit has no element method ${k}`);
    if (insideItemRenderer && k.startsWith("on_")) throw new Error(`${k} inside a virtual list's item renderer (Herdr throws there; use on_item_click)`);
    return (...a) => {
      state.calls.push([k, ...a.filter((x) => typeof x !== "function")]);
      if (k === "when") return a[0] ? a[1](el(id)) : el(id);
      if (k === "id") { state.ids.push(a[0]); return el(a[0]); }
      if (k === "on_click") { if (id != null) state.clicks[id] = a[0]; return el(id); }
      if (k === "on_item_click") { if (id != null) state.itemClicks[id] = a[0]; return el(id); }
      if (k === "on_key_down") state.keyDown.push(a[0]);
      if (k === "hover") state.hovers.push({ id, fn: a[0] });
      if (k === "on_action") state.actions[a[0]] = a[1];
      if ((k === "on_hover" || k === "on_mouse_move" || k === "on_mouse_up") && id != null) (state.on[id] ??= {})[k] = a.at(-1);
      if (k === "on_mouse_down" && id != null) (state.mouse[id] ??= {})[a[0]] = a[1];
      if (k === "on_mouse_down_out" && id != null) (state.on[id] ??= {})[k] = a[0];
      if (k === "on_link_click" && id != null) (state.on[id] ??= {})[k] = a[0];
      if (k === "children" && !Array.isArray(a[0])) throw new Error("children wants an array");
      if (k === "child" && (typeof a[0] === "string" || typeof a[0] === "number")) state.texts.push(String(a[0]));
      if (k === "child" && a[0] == null) throw new Error("child wants an element or a text");
      if (k === "child") attach(a[0]);
      if (k === "children") a[0].forEach(attach);
      return el(id);
    };
  },
}); idOf.set(p, id); return p; };
export class View {}
export const div = () => el(), v_flex = () => el(), h_flex = () => el();
export const svg = (path) => { state.svgs.push(path); return el(); };
export const image = (path) => { state.images.push(path); return el(); };
export const Input = { new: () => el() };
export const Popup = { new: (id, trigger) => { state.ids.push(id); attach(trigger); return el(id); } };
export const Textarea = { new: () => el() };
export const TextView = { markdown: (id, text) => { state.markdown.push({ id, text }); return el(id); } };
export const TextareaState = { new: (o = {}) => { let v = o.value ?? ""; const hs = {}; return { value: () => v, set_value(x) { v = x; }, focus() {}, release() { this.released = (this.released ?? 0) + 1; return true; }, set_auto_grow(min, max) { this.grow = [min, max]; }, on(ev, f) { (hs[ev] ??= []).push(f); return true; },
  fire(ev, cx = { notify() {}, stop_propagation() {} }, payload = {}) { for (const f of hs[ev] ?? []) f(payload, cx); } }; } };
export const InputState = { new: (o = {}) => {
  const handlers = {};
  let value = o.value ?? "", masked = false, released = 0, selected = null, focusAsked = 0;
  return { value: () => value, set_value(v) { value = v; }, on(ev, f) { (handlers[ev] ??= []).push(f); return true; },
    fire(ev, cx = { notify() {}, stop_propagation() {} }, payload = {}) { for (const f of handlers[ev] ?? []) f(payload, cx); },
    focus() { focusAsked++; }, set_selected_range(r) { selected = r; }, selected_range: () => selected ?? { start: value.length, end: value.length }, get selected() { return selected; }, get focusAsked() { return focusAsked; },
    release() { released++; return true; }, set_min() {}, set_max() {}, set_step() {},
    set_masked(m) { masked = m; }, get masked() { return masked; }, get released() { return released; }, placeholder: o.placeholder ?? "" };
} };
export const clickCx = () => { const cx = { stopped: 0, stop_propagation() { cx.stopped++; }, notify() {}, spawn: (f) => f(cx) }; return cx; };
export const VirtualListScrollHandle = { new: () => ({ release() {}, scroll_to_item() {} }) };
const drawEveryItem = (items, count) => {
  insideItemRenderer = true;
  try { items({ start: 0, end: count }); } finally { insideItemRenderer = false; }
};
export const v_virtual_list = (id, count, _sizes, _key, items) => {
  if (typeof items === "function") drawEveryItem(items, count);
  return el(id);
};
export const ScrollHandle = { new: () => ({ release() {}, scroll_to_item() {} }) };
export const Scrollbar = { vertical: () => el() };

export const H = {};
export function resetHost(over = {}) {
  Object.assign(H, { props: {}, shared: {}, runs: [], closed: [], opened: [], tree: null, settings: { dark: true },
    home: "/nowhere", appHome: "/nowhere", picked: null, pickedFiles: [], pickFiles: null, terminals: [], agents: [], spaces: [], machines: [{ name: null, layout: "ready" }], focused: null,
    keys: [], played: [], execs: [], exec: null, onRun: null, failWrites: 0, hangWrites: 0, commands: [], hcs: [], hcResult: null, programs: [], notified: [], events: [], agentsAsked: [], agentsFail: null, window: null, watchFolder: null }, over);
}
resetHost();
export const props = () => H.props, shared = (k) => H.shared[k] ?? null, setShared = (k, v) => { H.shared[k] = v; H.events.push(["shared", k]); };
export const run = (name, args) => { H.runs.push([name, args]); H.events.push(["run", name]); H.onRun?.(name, args); return null; };
export const closeOverlay = (id) => { H.closed.push(id); H.events.push(["close", id]); return null; };
export const openOverlay = (spec) => { H.opened.push(spec); H.events.push(["open", spec.props?.role ?? null]); return `ov${H.opened.length}`; };
export const layout = () => H.tree, settings = () => H.settings, home = () => H.home, appHome = () => H.appHome;
export const readTextFile = async (p) => { try { return await fsp.readFile(p, "utf8"); } catch { return null; } };
export const writeTextFile = async (p, text, expected) => {
  if (H.hangWrites > 0) { H.hangWrites--; await new Promise(() => {}); }
  if (H.failWrites > 0) { H.failWrites--; throw new Error("busy"); }
  if (expected !== undefined && (await readTextFile(p)) !== expected) throw new Error("changed");
  await fsp.writeFile(p, text);
  return null;
};
export const focused = () => H.focused, watchFolder = (dir) => (H.watchFolder ? H.watchFolder(dir) : new Promise(() => {})), terminals = () => H.terminals;
export const machines = () => H.machines;
export const agents = () => H.agents, spaces = () => H.spaces, nextCommand = () => (H.commands.length ? Promise.resolve(H.commands.shift()) : new Promise(() => {})), knownAgents = async (o) => {
  H.agentsAsked.push(o);
  if (H.agentsFail) throw H.agentsFail;
  return H.programs;
};
export const notify = (o) => { H.notified.push(o); return null; };
export const hc = async (args) => {
  H.hcs.push(args);
  const r = typeof H.hcResult === "function" ? await H.hcResult(args) : H.hcResult;
  return r ?? { code: 0, stdout: "", stderr: "" };
};
export const window = () => H.window ?? null;
const isFolderAsk = (command, args) => command === "test" && args?.[0] === "-d";
const isRealFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const isAskTaken = (command, args) => command === "rm" && args.length === 1 && args[0].includes("/agent-asks/");
function takeAskFile(path) {
  try { unlinkSync(path); } catch { return { code: 1, stdout: "", stderr: "" }; }
  return { code: 0, stdout: "", stderr: "" };
}
export const exec = async (command, args, options) => {
  if (isAskTaken(command, args)) return takeAskFile(args[0]);
  H.execs.push([command, args]);
  if (!H.exec && isFolderAsk(command, args)) return { code: isRealFolder(args[1]) ? 0 : 1, stdout: "", stderr: "" };
  return H.exec ? H.exec(command, args, options) : { code: 1, stdout: "", stderr: "" };
};
export const keys = () => H.keys, playSound = (s) => { H.played.push(s); return null; };
export const pickFolder = async () => H.picked;
export const pickFiles = async (o) => { H.pickedFiles.push(o); if (H.pickFiles) return H.pickFiles(o); return null; };
export const panes = () => H.panes ?? [];
