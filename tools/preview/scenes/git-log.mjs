import { InputState, TextareaState, div } from "../dom-stub.mjs";
import { imp, modImp, both, text, tr, handlers, LANG, NOW } from "./kit.mjs";
import { TASKS } from "./tasks.mjs";

const D = text("git-log");
const { gitLogView } = await imp("ui/git-log.js");
const { graphRows } = await imp("lib/git-graph.js");
const { splitRows, changeCount } = await imp("lib/git-diff.js");
const { pathTree } = await imp("lib/git-paths.js");
const { fileRows } = await imp("lib/git-log.js");
const { TIP, tipView } = await modImp("patchbay-tabs", "stripe.js");

const HOUR = 3600000;
const TIP_TOP = 46;
const TIP_RIGHT = 72;
const HOVERED = "pb-git-cherryPick";

const commitOf = (c) => ({ id: c.id, subject: c.subject, author: D.authors[c.author], at: NOW - c.hours * HOUR,
  parents: c.parents, merge: Boolean(c.merge), refs: (c.refs ?? []).map(([kind, name]) => ({ kind, name })) });
const COMMITS = D.commits.map(commitOf);

function input(placeholder, value = "") {
  const state = InputState.new({ placeholder });
  if (value) state.set_value(value);
  return state;
}

function detailOf(id) {
  const c = D.commits.find((x) => x.id === id);
  return { ...D.detail, hash: c.hash, subject: c.subject, author: D.authors[c.author], at: NOW - c.hours * HOUR };
}

function modelOf({ picked = "c2", filtered = false, file = null, diff = null, body = null } = {}) {
  const shown = filtered ? COMMITS.filter((c) => c.subject.includes(D.query)) : COMMITS;
  const ids = new Set(shown.map((c) => c.id));
  const commits = shown.map((c) => ({ ...c, parents: c.parents.filter((p) => ids.has(p)) }));
  return { lang: LANG, now: NOW, project: D.project, head: "c1",
    refInput: input(tr("git.findRef")), findInput: input(tr("git.find"), filtered ? D.query : ""),
    filters: filtered ? { branch: "main" } : {}, menu: filtered ? "user" : null, flags: filtered ? { case: true } : {},
    state: "ready", canCherryPick: true, split: 0.5, show: { refs: true, details: true },
    menuItems: [{ value: null, label: tr("git.all"), on: true }, ...D.authors.map((label) => ({ value: label, label }))],
    refs: { remote: ["origin/main"], tags: ["v0.9"], picked: filtered ? "main" : "HEAD", local: D.branches, open: { local: true } },
    commits, graph: graphRows(commits), picked, detail: { ...detailOf(picked), picked: file, ...(body ? { body } : {}) }, diff };
}

function withTip(view, tk) {
  return div().relative().size_full().child(view)
    .child(div().absolute().top(TIP_TOP).right(TIP_RIGHT).w(TIP.width).h(tk.size.row)
      .child(tipView({ tk, c: tk.color }, tr("git.cherryPick"))));
}

both("git-log", { ...TASKS, hover: [HOVERED] }, (tk) => ({
  about: D.window.about, note: D.window.note.picked, build: () => withTip(gitLogView(modelOf({}), tk, tr, handlers()), tk) }));
both("git-log_filter", TASKS, (tk) => ({
  about: D.window.about, note: D.window.note.filtered, build: () => gitLogView(modelOf({ filtered: true }), tk, tr, handlers()) }));

const Y = D.inside_diff;
const insideDiff = { file: { path: Y.path, index: 1, count: Y.count }, left: Y.left, right: Y.right, changes: changeCount(Y.hunks), mode: "split", at: 0,
  blocks: Y.hunks.flatMap((hk, i) => [...(i > 0 ? [{ gap: hk.gapBefore }] : []), { rows: splitRows(hk) }]) };
both("git-log_diff", TASKS, (tk) => ({
  about: D.inside.about, note: D.inside.note,
  build: () => gitLogView(modelOf({ file: "scripts/install.sh", diff: insideDiff, body: D.long_body }), tk, tr, handlers()) }));

for (const mode of ["unified", "binary"]) {
  both(`git-log_${mode}`, TASKS, (tk) => ({ about: D.inside.about,
    build: () => gitLogView(modelOf({ diff: { ...insideDiff, mode: "unified", binary: mode === "binary" } }), tk, tr, handlers()) }));
}
for (const state of ["loading", "empty", "norepo", "failed"]) {
  both(`git-log_${state}`, TASKS, (tk) => ({ about: D.window.about,
    build: () => gitLogView({ ...modelOf(), state: state === "empty" ? "ready" : state,
      commits: [], detail: null, error: D.error }, tk, tr, handlers()) }));
}

const P = D.paths;
const pathsModel = (over) => ({ ...modelOf({}), ...over });
const tree = { rows: pathTree(P.files, { open: Object.fromEntries(P.open.map((k) => [k, true])), checked: P.checked }), changed: true };
both("git-paths_menu", TASKS, (tk) => ({ about: P.about, note: P.note.menu,
  build: () => gitLogView(pathsModel({ menu: "paths" }), tk, tr, handlers()) }));
both("git-paths_text", TASKS, (tk) => ({ about: P.about, note: P.note.text,
  build: () => gitLogView(pathsModel({ menu: "paths-text", paths: ["docs", "mods/patchbay/ui"],
    pathsText: TextareaState.new({ value: P.typed }) }), tk, tr, handlers()) }));
both("git-paths_tree", TASKS, (tk) => ({ about: P.about, note: P.note.tree,
  build: () => gitLogView(pathsModel({ paths: P.checked, pathTree: tree }), tk, tr, handlers()) }));

const FM = D.file_menu;
const menuFiles = fileRows(FM.status.join("\0"), D.project);
const fileMenuModel = () => {
  const m = modelOf({ file: Y.path, diff: { ...insideDiff, file: { ...insideDiff.file, count: 7 } } });
  return { ...m, menu: "files", detail: { ...m.detail, files: menuFiles } };
};
both("git-log_filemenu", TASKS, (tk) => ({ about: FM.about, note: FM.note,
  build: () => gitLogView(fileMenuModel(), tk, tr, handlers()) }));

const L = D.local;
const oldEnd = (hk) => hk.oldStart + hk.lines.filter((x) => !x.startsWith("+")).length;
const localDiff = { file: { path: L.path, index: 1, count: 1 }, left: L.left, right: L.right, changes: changeCount(L.hunks), mode: "split", at: 1,
  blocks: L.hunks.flatMap((hk, i) => [...(i > 0 ? [{ gap: hk.oldStart - oldEnd(L.hunks[i - 1]) }] : []), { rows: splitRows(hk) }]) };
function localModel() {
  const base = modelOf({ file: L.path, diff: localDiff });
  const local = { id: "local", subject: L.subject, author: "", at: NOW, parents: ["c1"], merge: false, refs: [] };
  const commits = [local, ...base.commits];
  return { ...base, project: L.project, commits, graph: graphRows(commits), picked: "local",
    detail: { ...base.detail, hash: "", subject: L.subject, author: "", at: NOW, body: "", branches: [], files: L.files, picked: L.path } };
}
both("git-log_local", TASKS, (tk) => ({ about: text("code-tabs").changes.about, note: L.note,
  build: () => gitLogView(localModel(), tk, tr, handlers()) }));
