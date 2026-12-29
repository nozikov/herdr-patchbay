export const FALLBACK = Object.freeze({
  dark: true,
  lang: "en",
  color: Object.freeze({
    canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
    fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97",
    acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
    wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
  }),
  size: Object.freeze({ row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 }),
  text: Object.freeze({ terminal: "Terminal", files: "Files", changes: "Changes", zoomed: "{name} Z",
    here: "This computer", machineAdd: "Add machine", machineManage: "Manage machines",
    git: "Git", tasks: "Tasks", ideas: "Ideas", history: "History", settings: "Settings", keys: Object.freeze({ git: "⌘G", tasks: "⌘⇧K", ideas: "⌘I", history: "⌘⇧H" }) }),
});

const obj = (v) => (v && typeof v === "object" ? v : {});

function uiHead(published) {
  const p = obj(published);
  const pc = obj(p.color);
  return {
    dark: typeof p.dark === "boolean" ? p.dark : FALLBACK.dark,
    lang: typeof p.lang === "string" ? p.lang : FALLBACK.lang,
    color: { ...FALLBACK.color, ...pc, btn: pc.btn ?? pc.acc ?? FALLBACK.color.btn },
    size: { ...FALLBACK.size, ...obj(p.size) },
  };
}

export function uiOf(published) {
  const p = obj(published);
  return {
    ...uiHead(published),
    tint: obj(p.tint),
    text: { ...FALLBACK.text, ...obj(p.text) },
  };
}

export const STALE_MS = 10000;

export function staleBoot(published, start) {
  if (!published || typeof published !== "object") return true;
  if (typeof published.boot !== "number") return true;
  return published.boot < start - STALE_MS;
}

export function tabEntries(published, start) {
  const tabs = published?.tabs;
  if (staleBoot(published, start) || !tabs || typeof tabs !== "object" || Array.isArray(tabs)) return {};
  return tabs;
}

export function stateOfTab(tab, entry) {
  if (entry?.state) return entry.state;
  if (tab?.status === "blocked") return "waiting";
  if (tab?.status === "working" || tab?.status === "done") return tab.status;
  return "idle";
}

export const shownTabs = (space) => (space?.tabs ?? []).filter((x) => !x.settled);

export function tabPlaces(published, start) {
  const places = published?.places;
  if (staleBoot(published, start) || !places || typeof places !== "object" || Array.isArray(places)) return {};
  return places;
}

export function barTabs(spaceList, places) {
  const space = shownSpace(spaceList);
  const current = shownTab(space);
  const place = current ? placeOf(places, current.id) : null;
  const mine = shownTabs(space).map((tab) => ({ tab, space: space.id }));
  if (!place) return { place: null, current: current?.id ?? null, tabs: mine };
  const tabs = mine.filter((x) => { const p = placeOf(places, x.tab.id); return !p || p.key === place.key; });
  return { place, current: current.id, tabs: [...tabs, ...otherSpacesTabs(spaceList, space, places, place.key)] };
}

const shownSpace = (spaceList) => (spaceList ?? []).find((s) => s?.active) ?? null;
const shownTab = (space) => (space?.tabs ?? []).find((x) => x.active) ?? null;
const placeOf = (places, id) => (Object.hasOwn(places ?? {}, id) ? places[id] : null);

function otherSpacesTabs(spaceList, space, places, key) {
  const out = [];
  for (const s of spaceList) {
    if (!s || s === space) continue;
    for (const tab of shownTabs(s)) if (placeOf(places, tab.id)?.key === key) out.push({ tab, space: s.id });
  }
  return out;
}

const ROUNDING_PX = 1;

const widthOf = (widths, id) => widths[id] ?? 0;
const totalOf = (ids, widths) => ids.reduce((sum, id) => sum + widthOf(widths, id), 0);

export function tabsOverflow(ids, widths, strip) {
  if (typeof strip !== "number" || strip <= 0) return false;
  return totalOf(ids, widths) - strip >= ROUNDING_PX;
}

export function clampOffset(ids, widths, strip, offset) {
  const most = Math.max(0, totalOf(ids, widths) - strip);
  return Math.min(Math.max(0, offset), most);
}

function spanOf(ids, widths, id) {
  const at = ids.indexOf(id);
  if (at < 0) return null;
  const left = totalOf(ids.slice(0, at), widths);
  return { left, right: left + widthOf(widths, id) };
}

export function revealOffset(ids, widths, strip, offset, id) {
  const span = spanOf(ids, widths, id);
  if (!span) return offset;
  if (span.left < offset) return span.left;
  if (span.right > offset + strip) return clampOffset(ids, widths, strip, span.right - strip);
  return offset;
}

export function hiddenTabs(ids, widths, strip, offset) {
  if (!tabsOverflow(ids, widths, strip)) return [];
  return ids.filter((id) => {
    const { left, right } = spanOf(ids, widths, id);
    return left < offset - ROUNDING_PX || right > offset + strip + ROUNDING_PX;
  });
}

export function wheelStep(delta) {
  return Math.abs(delta.x) > Math.abs(delta.y) ? -delta.x : -delta.y;
}

export function newTasks(state, hello) {
  if (typeof state?.pub !== "number" || typeof hello !== "number" || typeof state.badge !== "number") return 0;
  return state.pub >= hello && state.badge > 0 ? state.badge : 0;
}

export const ideasCount = (ideas) => (Number.isInteger(ideas?.count) && ideas.count > 0 ? ideas.count : 0);

export function tabName(tab, entry, program, text) {
  const name = entry?.name || (/^tb\d+$/.test(tab?.name ?? "") ? program?.name ?? text.terminal : tab?.name ?? "");
  return tab?.zoomed ? text.zoomed.replace("{name}", name) : name;
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function windowDesign(tabsWidth, zoom, root) {
  const row = findNode(root, "tabs-row");
  if (!isPositive(tabsWidth) || !row) return null;
  const z = isPositive(zoom) ? zoom : 1;
  const px = plusRowSiblings(tabsWidth / z, row);
  return px + edgePx(findNode(root, "sidebar"), root) + edgePx(findNode(root, "stripe"), root);
}

const isPositive = (n) => n > 0;
function plusRowSiblings(px, row) {
  let sum = px;
  for (const n of row.children ?? []) if (n.id !== "tabs" && !n.hidden) sum += n.size?.px ?? 0;
  return sum;
}
const edgePx = (node, root) => (node && !node.hidden ? (node.size?.px ?? 0) + (root.divider?.width ?? 0) : 0);

export function sidebarKey(root) {
  const sidebar = findNode(root, "sidebar");
  if (!sidebar) return "none";
  return sidebar.hidden ? "hidden" : String(sidebar.size?.px ?? 0);
}

export const SETTLE = 300;
export function widthToPublish(measured, now, zoom, root, sent) {
  if (!measured || now - measured.at < SETTLE) return null;
  if (sidebarKey(root) !== measured.side) return null;
  const px = windowDesign(measured.w, zoom, root);
  if (px === null) return null;
  const width = Math.round(px);
  return width === sent ? null : width;
}

const liveTabIds = (spaceList) => new Set((spaceList ?? []).flatMap((s) => shownTabs(s).map((x) => x.id)));

export function placeAfterClose(prev, bar, spaceList) {
  if (!prev?.place || !bar?.current || bar.current === prev.current || bar.place?.key === prev.place.key) return null;
  const alive = liveTabIds(spaceList);
  if (alive.has(prev.current)) return null;
  const at = prev.ids.indexOf(prev.current);
  const order = at < 0 ? prev.ids : [...prev.ids.slice(at + 1), ...prev.ids.slice(0, at).reverse()];
  return order.find((id) => alive.has(id)) ?? null;
}

export const barMemory = (bar) => ({ current: bar.current, place: bar.place, ids: bar.tabs.map((x) => x.tab.id) });
