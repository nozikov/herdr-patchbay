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
  text: Object.freeze({
    title: "Files",
    loadingFiles: "Loading files…",
    noFiles: "No files",
    noFolder: "No folder",
    limited: "File list limited to 500 entries per folder and 5,000 total",
    cannotList: "Cannot list this folder",
  }),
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
    text: { ...FALLBACK.text, ...obj(obj(p.text).fileView) },
    tint: { add: obj(p.tint).add ?? null },
  };
}

export function absOf(root, path) {
  if (typeof path !== "string" || !path) return null;
  if (path.startsWith("/")) return path;
  return root ? `${root}/${path}` : null;
}

export function shownPath(abs, root, home) {
  if (root && abs.startsWith(`${root}/`)) return abs.slice(root.length + 1);
  if (home && abs.startsWith(`${home}/`)) return `~${abs.slice(home.length)}`;
  return abs;
}

export function hiddenIn(panel, body) {
  if (!panel) return false;
  if (panel.hidden === true) return true;
  const top = typeof body?.active === "string" ? body.active : body?.children?.[0]?.id ?? "files";
  return top !== "files";
}

export function escRuns(workView) {
  if (workView === "chat") return [["layout.hide", { id: "panel" }], ["patchbay-chat.focus"]];
  return [["pane.go", { direction: "left" }], ["layout.hide", { id: "panel" }]];
}

export const PER_FOLDER = 500, TOTAL = 5000;

export function layoutNode(tree, id) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.id === id) return n;
    if (Array.isArray(n.children)) stack.push(...n.children);
  }
  return null;
}

export function workViewActive(wv) {
  if (!wv) return null;
  if (typeof wv.active === "string") return wv.active;
  return wv.children?.[0]?.id ?? null;
}

export function capEntries(entries, used, per, total) {
  const room = Math.max(0, Math.min(per, total - used));
  const list = entries.slice(0, room).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  return { list, limited: entries.length > per || used + entries.length > total };
}

export function markOf(xy) {
  if (xy === "??" || xy.includes("A")) return "A";
  if (xy.includes("U")) return "U";
  if (xy.includes("D")) return "D";
  return "M";
}

export function marksFrom(stdout, top, limit) {
  const marks = {};
  for (const entry of stdout.split("\0").filter(Boolean).slice(0, limit)) {
    marks[`${top.trim()}/${entry.slice(3)}`] = markOf(entry.slice(0, 2));
  }
  return marks;
}

export function emptyKey({ error, loading, root }) {
  if (error) return "cannotList";
  if (loading) return "loadingFiles";
  return root ? "noFiles" : "noFolder";
}

export const OPEN_LATE = 5000;

export function takeOpen(req, seen, now) {
  if (!req || typeof req !== "object" || !Number.isFinite(req.at)) return { act: false, seen };
  if (req.at <= seen) return { act: false, seen };
  const act = !req.taken && typeof req.path === "string" && req.path.startsWith("/") && now - req.at <= OPEN_LATE;
  return { act, seen: req.at };
}

export function rootFor(path, treeRoot) {
  if (treeRoot && path.startsWith(`${treeRoot}/`)) return treeRoot;
  return path.slice(0, path.lastIndexOf("/")) || "/";
}
