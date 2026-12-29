export { REPO, LINE_HEIGHT, METHODS, assetFile } from "./dom/assets.mjs";
export { View, div, h_flex, v_flex, svg, image, nodeOf } from "./dom/node.mjs";
export {
  InputState, TextareaState, Input, NumberInput, Popup, Textarea, EditorState, Editor, TextView, VirtualListScrollHandle,
  ScrollHandle, v_virtual_list, h_virtual_list, Scrollbar, makeCx,
} from "./dom/base.mjs";
export {
  H, resetHost, props, shared, setShared, run, openOverlay, closeOverlay, notify, layout, layouts, settings, theme,
  themes, fonts, home, appHome, window, placement, machines, spaces, panes, agents, terminals, focused, keys, commands,
  setAgentOrder, playSound, readTextFile, writeTextFile, exec, hc, watchFolder, nextCommand, knownAgents, pickFolder, pickFiles,
} from "./dom/host.mjs";
export { markdownHtml } from "./dom/markdown.mjs";
export { toHtml, pageCss } from "./dom/html.mjs";

if (typeof globalThis.localStorage === "undefined") {
  const m = new Map();
  globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }, clear: () => m.clear() };
}
