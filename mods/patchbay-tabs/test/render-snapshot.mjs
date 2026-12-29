import "./stubs/hooks.mjs";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { state, resetHost, tree, hoverStyle } from "./stubs/ui.mjs";

const NOW = 1_700_000_000_000;
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
const { default: Tabs } = await import("../main.js");

const TABS = [
  { id: "t1", name: "one", active: true, status: "working" }, { id: "t2", name: "tb3", status: "blocked" },
  { id: "t3", name: "gone", settled: true }, { id: "t4", name: "four", status: "done", zoomed: true },
];
const SPACES = [{ id: "s1", active: true, tabs: TABS }, { id: "s2", tabs: [{ id: "t5", name: "five" }, { id: "t6", name: "tb9" }] }];
const SPACES_2 = [{ id: "s1", active: true, tabs: TABS.map((x) => ({ ...x, active: x.id === "t2" })) }, SPACES[1]];
const PANES = [
  { pane: "p1", tab: "t1", program: { name: "zsh" } }, { pane: "p2", tab: "t1", program: { agent: true, key: "claude", name: "Claude" } },
  { pane: "p3", tab: "t2", program: { name: "vim", agent: false } }, { pane: "p6", tab: "t6", program: { agent: true, key: "x", icon: "x.svg", name: "X" } },
];
const ENTRIES = { t1: { name: "Fix the bar", state: "working", ch: "#123456", glyph: "g.svg" }, t4: { state: "waiting" }, t5: { name: "Five" } };
const PLACES = { t1: { key: "k", label: "proj", wt: true }, t2: { key: "k", label: "proj" }, t4: { key: "other", label: "o" }, t5: { key: "k", label: "proj" }, t6: { key: "z" } };
const LAYOUT = (over = {}) => ({
  id: "root", traffic_lights: [300, 14], divider: { width: 1 },
  children: [{ id: "sidebar", size: { px: 288 }, ...over.sidebar },
    { id: "tabs-row", children: [{ id: "tabs" }, { id: "x", size: { px: 40 } }, { id: "y", hidden: true, size: { px: 9 } }] },
    { id: "panel", hidden: over.hidden ?? false }, { id: "panel-body", active: over.active ?? "files" }],
});
const MAC = { platform: "macos", titlebar: "none", fullscreen: false };
const S = (over) => ({ spaces: SPACES, panes: PANES, layout: LAYOUT(), window: MAC, shared: { "patchbay.tabs": { boot: NOW, tabs: ENTRIES, places: PLACES } }, ...over });
const SCENES = {
  "empty": {},
  "folder-mac": S({}),
  "folder-mac-other": S({ spaces: SPACES_2, layout: LAYOUT({ active: "changes" }) }),
  "folder-plain": S({ spaces: [{ ...SPACES[0], tabs: TABS.map((x) => ({ ...x, active: x.id === "t4" })) }, SPACES[1]], layout: LAYOUT({ sidebar: { hidden: true }, hidden: true }) }),
  "fullscreen": S({ window: { ...MAC, fullscreen: true } }),
  "zoomed": S({ settings: { zoom: 0.5 } }),
  "titlebar": S({ window: { ...MAC, titlebar: "native" } }),
  "sidebar-unsized": S({ layout: LAYOUT({ sidebar: { size: null } }) }),
  "no-lights": S({ layout: { ...LAYOUT(), traffic_lights: null } }),
  "no-place-windows": S({ shared: { "patchbay.tabs": { boot: NOW, tabs: ENTRIES }, "workspace.panels": ["files"] }, window: { platform: "windows", buttons: true, maximized: true } }),
  "windows-restored": S({ window: { platform: "windows", buttons: true, maximized: false }, shared: { "workspace.panels": ["changes", "side"] } }),
  "linux-buttons": S({ window: { platform: "linux", buttons: true }, shared: { "workspace.panels": [] }, layout: null }),
  "stale": S({ shared: { "patchbay.tabs": { boot: NOW - 60_000, tabs: ENTRIES, places: PLACES } } }),
};
const EVENTS = [[{ click_count: 1, delta: { y: -2 }, width: 640 }, 0], [{ click_count: 2, delta: { y: 2 }, width: 640 }, null], [{ click_count: 1, delta: { y: 0.5 }, width: 700 }, 1]];

const sha = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
function builderCallsIn(t) {
  if (Array.isArray(t)) return t.reduce((n, x) => n + builderCallsIn(x), 0);
  if (!t || typeof t !== "object" || !t.c) return 0;
  return t.c.length + builderCallsIn(t.a) + builderCallsIn(t.c);
}
const view = () => Object.assign(Object.create(Tabs.prototype), { start: NOW, pressed: null, panels: { s1: "changes" }, measured: null, sentWidth: null, widths: {}, strip: 0, offset: 0 });

function calls(v) {
  const out = [];
  for (const [at, m, args, fn] of state.handlers) {
    if (m === "when") continue;
    if (m === "hover") { const s = fn(hoverStyle()); out.push([at, m, tree(s, `${at}.style`)]); continue; }
    for (const [e, pressed] of EVENTS) {
      Object.assign(state, { runs: [], overlays: [], shared: { ...state.shared } });
      v.pressed = pressed;
      const cx = { stopped: 0, stop_propagation() { cx.stopped++; }, notify() {} };
      fn(e, cx);
      out.push([at, m, args, state.runs, state.overlays, v.pressed, v.measured, cx.stopped, state.shared["patchbay.window.width"] ?? null]);
    }
  }
  return out;
}

export function snapshot(partsUnhashed = false) {
  const real = Date.now;
  Date.now = () => NOW;
  try {
    const out = {};
    for (const [name, scene] of Object.entries(SCENES)) {
      resetHost(structuredClone(scene)); store.clear();
      const v = view();
      const drawn = tree(v.render());
      const rendered = [state.runs, [...store], v.pending ?? null, v.space ?? null];
      const handled = calls(v);
      out[name] = partsUnhashed ? { drawn, rendered, handled } : { calls: builderCallsIn(drawn), tree: sha(drawn), rendered: sha(rendered), handlers: handled.length, handled: sha(handled) };
    }
    return out;
  } finally { Date.now = real; }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
