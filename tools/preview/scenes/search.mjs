import { imp, both, text, tr, tokens, LANG, HOME } from "./kit.mjs";
import { InputState, VirtualListScrollHandle } from "../dom-stub.mjs";
import { CFG, SESSIONS } from "./fixtures.mjs";

const D = text("search");
const { findView } = await imp("ui/find.js");
const { itemsOf } = await imp("lib/find.js");
const { FIND_WIDTH, findHeight } = await imp("roles/shared.js");
const { jumpRows } = await imp("lib/jump.js");
const { sessionRow } = await imp("roles/find.js");
const { settingRows } = await imp("lib/find-settings.js");
const { fileScope, scopeLabel, fileRows: fileRowsOf } = await imp("lib/find-files.js");

const HUE = new Map(CFG.worlds.flatMap((w) => w.projects.map((p) => [p.name, w.hue])));

function sessionRows() {
  const cwd = new Map(SESSIONS.map((s) => [s.id, s.cwd ?? null]));
  return jumpRows(SESSIONS, CFG).map((r) => sessionRow({ ...r, cwd: cwd.get(r.id) }, HOME));
}

const simple = (kind, rows, whereOf, metaOf = (r) => r.project) => rows.map((r) => ({ ...r, kind, meta: metaOf(r), hue: HUE.get(r.project) ?? null, where: whereOf(r) }));

const PROJECT = CFG.worlds.flatMap((w) => w.projects).find((p) => p.id === "patrons");
const SCOPE_CFG = { worlds: CFG.worlds };
const FILE_SCOPE = fileScope(SCOPE_CFG, { projectId: PROJECT.id, dir: SESSIONS[0].cwd });
export const SCOPE = scopeLabel(FILE_SCOPE);
const FOLDER_OF = { OPC: FILE_SCOPE.folders[0], SVC: FILE_SCOPE.folders[1] };

function fileRows() {
  return Object.entries(FOLDER_OF).flatMap(([repo, folder]) => {
    const own = D.files.filter((f) => f.repo === repo);
    const outside = new Set(own.filter((f) => f.outside === true).map((f) => f.path));
    return fileRowsOf(folder, own.map((f) => f.path), outside, FILE_SCOPE, HOME).map((row, i) => ({ ...row, id: own[i].id }));
  });
}

export const BY_KIND = Object.freeze({
  sessions: sessionRows(),
  files: fileRows(),
  history: simple("history", D.history, (r) => `${r.project} · ${r.when}`, (r) => `${r.when} · ${r.project}`),
  tasks: simple("tasks", D.tasks, (r) => `${r.key} · ${r.sub}`),
  ideas: simple("ideas", D.ideas, (r) => `${r.project} · ${r.sub}`),
  settings: settingRows("ru"),
});
const NO_FILES = Object.freeze({ ...BY_KIND, files: [] });

export function findInput(value, placeholder) {
  const s = InputState.new({ placeholder });
  s.set_value(value);
  return s;
}

export function findFrame(tk, { tab, query, wide = false, project = true, current = 0, empty = null, handlers }) {
  const items = itemsOf(project ? BY_KIND : NO_FILES, tab, query, wide);
  const selected = items[current] ?? null;
  const files = tab === "files";
  const placeholder = files ? tr("find.filesPlaceholder", { scope: SCOPE }) : tr("find.placeholder");
  const ui = { tab, wide, input: findInput(query, placeholder), scroll: VirtualListScrollHandle.new(), current: selected?.id ?? null, selected,
    empty: tr(empty ?? (files && !project ? "find.noProject" : "find.empty")), placeholder };
  return { items, view: findView(items, ui, tk, LANG, handlers) };
}

const quiet = { tab() {}, wide() {}, pick() {}, move() {}, close() {}, seen() {}, wheel() {} };
const FRAME = { width: FIND_WIDTH, height: findHeight(tokens(false).size) };
const scene = (name, note, o) => both(`SearchAll_${name}`, FRAME,
  (tk) => ({ about: D.about, note, build: () => findFrame(tk, { ...o, handlers: quiet }).view }));
const [ANY, DENSE, , NOTHING, FILE] = D.queries;

scene("all", D.note.all, { tab: "all", query: ANY });
scene("query", D.note.query, { tab: "all", query: DENSE });
scene("files", D.note.files, { tab: "files", query: FILE });
scene("files_wide", D.note.files_wide, { tab: "files", query: FILE, wide: true });
scene("files_none", D.note.files_none, { tab: "files", query: ANY, project: false });
scene("settings", D.note.settings, { tab: "settings", query: ANY });
scene("sessions", D.note.sessions, { tab: "sessions", query: ANY });
scene("empty", D.note.empty, { tab: "all", query: NOTHING });
scene("searching", D.note.searching, { tab: "all", query: NOTHING, empty: "find.searching" });
scene("failed", D.note.failed, { tab: "history", query: NOTHING, empty: "find.failed" });
