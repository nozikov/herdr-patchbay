import { glyphOf } from "./glyph.js";
import { t } from "./i18n.js";
import en from "./locales/en.js";
import { underRoots } from "./tree.js";
import { DEFAULT_CONFIG } from "./config.js";
import { plainLine } from "./status-tree.js";
import { markOf } from "./world-mark.js";
import { wantedView } from "./view.js";

const CHAT_KEYS = Object.keys(en).filter((k) => k.startsWith("chat."));
const VIEW_KEYS = Object.keys(en).filter((k) => k.startsWith("view."));
const FILES_KEYS = Object.keys(en).filter((k) => k.startsWith("files."));

const URGENCY = { waiting: 0, working: 1, done: 2, seen: 3, idle: 4 };
const rank = (state) => URGENCY[state] ?? 5;

const SAID_MOST = 240;
const saidLine = (text) => plainLine(text)?.slice(0, SAID_MOST) ?? null;

function saidOf(s) {
  const ask = s.state === "waiting" ? saidLine(s.question) ?? saidLine(s.command) : null;
  const told = s.state === "waiting" ? null : saidLine(s.outcome);
  return { ...(ask ? { ask } : {}), ...(told ? { told } : {}) };
}

const projectNames = (config) => new Map((config?.worlds ?? []).flatMap((w) => (w.projects ?? []).map((p) => [`${w.id}/${p.id}`, p.name || p.id])));

const shareProject = (s, projects, worldNames) => projects.get(`${s.worldId}/${s.projectId}`) ?? (s.coordinates != null ? worldNames.get(s.coordinates) ?? null : null);

const viewShare = (s, config) => (wantedView(s, null, config?.chat?.defaultView) === "chat" ? { view: "chat" } : {});

export function tabsShare(sessions, config, channel) {
  const marks = new Map((config?.worlds ?? []).map((w) => [w.id, markOf(w)]));
  const worldNames = new Map((config?.worlds ?? []).map((w) => [w.id, w.name || w.id]));
  const projects = projectNames(config);
  const best = new Map();
  for (const s of sessions ?? []) {
    if (!s?.tab) continue;
    const had = best.get(s.tab);
    if (had && rank(had.state) <= rank(s.state)) continue;
    best.set(s.tab, s);
  }
  const out = {};
  for (const tab of [...best.keys()].sort()) {
    const s = best.get(tab);
    const mark = markOf(s.worldId == null ? null : marks.get(s.worldId));
    out[tab] = { name: s.name, state: s.state, glyph: glyphOf(s.program), ...mark, ch: mark.hue == null ? null : channel(mark.hue),
      project: shareProject(s, projects, worldNames), ...saidOf(s), ...(s.asked ? { asked: s.asked } : {}), ...viewShare(s, config) };
  }
  return out;
}

const base = (p) => String(p ?? "").replace(/\/+$/, "").split("/").pop();

export function placeOf(config, projectId, cwd) {
  const project = projectId ? (config?.worlds ?? []).flatMap((w) => w.projects).find((p) => p.id === projectId) ?? null : null;
  if (project && underRoots(cwd, project.worktreeRoots)) {
    const root = project.worktreeRoots.find((r) => underRoots(cwd, [r]));
    return { key: `w:${cwd}`, label: cwd.slice(root.length + 1) || base(cwd), wt: true };
  }
  if (project) return { key: `p:${project.id}`, label: project.name || project.id, wt: false };
  return typeof cwd === "string" && cwd ? { key: `d:${cwd}`, label: base(cwd), wt: false } : null;
}

function placeTabs(found, rows, config, folderOf) {
  for (const r of rows ?? []) {
    if (!r?.tab || found.has(r.tab)) continue;
    const world = r.coordinates != null ? (config?.worlds ?? []).find((w) => w.id === r.coordinates) : null;
    const place = world ? { key: `c:${r.coordinates}`, label: world.name || world.id, wt: false } : placeOf(config, r.projectId, folderOf(r));
    if (place) found.set(r.tab, place);
  }
}

const outermostTree = (p, trees) => (p.wt && trees.find((tree) => p.key.startsWith(`${tree.key}/`))) || p;

export function tabPlaces(sessions, shells, config) {
  const found = new Map();
  placeTabs(found, sessions, config, (s) => s.dir ?? s.cwd);
  placeTabs(found, shells, config, (sh) => sh.cwd);
  const trees = [...found.values()].filter((p) => p.wt).sort((a, b) => a.key.length - b.key.length);
  const out = {};
  for (const tab of [...found.keys()].sort()) out[tab] = outermostTree(found.get(tab), trees);
  return out;
}

const listOf = (v) => (Array.isArray(v) ? v : []);

export function worldsShare(config) {
  return listOf(config?.worlds).map((w) => ({ id: w.id, ...markOf(w),
    projects: listOf(w.projects).map((p) => ({ id: p.id, name: p.name || p.id, folder: p.folder ?? null, repos: listOf(p.repos), worktreeRoots: listOf(p.worktreeRoots) })) }));
}

export function tabsUi(tk, dark, lang, config = null) {
  return {
    dark, lang, density: tk.density ?? "normal", color: tk.color, size: tk.size, font: tk.font, board: tk.board,
    worlds: worldsShare(config),
    links: config?.chat?.linkBrowsers ?? DEFAULT_CONFIG.chat.linkBrowsers,
    notices: { ...DEFAULT_CONFIG.notices, ...(config?.notices ?? {}) },
    tint: { wait: tk.tint.wait, run: tk.tint.run, pad: tk.tint.pad, add: tk.tint.add, del: tk.tint.del, found: tk.tint.found, foundNow: tk.tint.foundNow, ringWait: tk.tint.ringWait, ringDone: tk.tint.ringDone },
    text: { terminal: t(lang, "tabs.terminal"), files: t(lang, "tabs.files"), changes: t(lang, "tabs.changes"),
      zoomed: t(lang, "tabs.zoomed"), here: t(lang, "tabs.here"),
      machineAdd: t(lang, "tabs.machineAdd"), machineManage: t(lang, "tabs.machineManage"),
      tasks: t(lang, "tasks.title"), ideas: t(lang, "ideas.title"), history: t(lang, "history.title"), git: t(lang, "git.title"),
      settings: t(lang, "sidebar.settings"), keys: { git: t(lang, "git.key"), tasks: t(lang, "tasks.key"), ideas: t(lang, "ideas.key"), history: t(lang, "history.key") }, chat: Object.fromEntries(CHAT_KEYS.map((k) => [k.slice(5), t(lang, k)])),
      view: Object.fromEntries(VIEW_KEYS.map((k) => [k.slice(5), t(lang, k)])),
      fileView: Object.fromEntries(FILES_KEYS.map((k) => [k.slice(6), t(lang, k)])) },
  };
}
