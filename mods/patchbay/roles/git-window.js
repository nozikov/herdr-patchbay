import { InputState, VirtualListScrollHandle } from "gpui-base";
import { props, settings, shared, setShared, closeOverlay } from "herdr";
import { run, layout } from "./now.js";
import { isDark } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { diffRowIndex } from "../ui/git-diff.js";
import { gitLogView } from "../ui/git-log.js";
import { tok, HISTORY_TYPING_MS, GIT_MEMORY, GIT_CLOSED, FILES_OPEN, FILES_WAKE } from "./shared.js";
import { configFileOpen } from "../lib/settings.js";
import { gitDataMethods } from "./git-data.js";
import { gitMenuMethods, gitMenuItems } from "./git-menu.js";
import { gitPathsMethods, gitPathsModel } from "./git-paths.js";

const cleanFlags = () => ({ regex: false, case: false });
const cleanFilters = () => ({ branch: null, user: null, date: null, paths: null });

function gitMemory(saved, fresh) {
  if (fresh) return { text: "", flags: cleanFlags(), filters: cleanFilters(), paths: [], picked: null };
  return { text: saved.text ?? "", flags: saved.flags ?? cleanFlags(), filters: saved.filters ?? cleanFilters(),
    paths: saved.paths ?? [], picked: saved.picked ?? null };
}

function gitState(p, cx) {
  const saved = shared(GIT_MEMORY) ?? {}, lang = p.lang ?? "en";
  const memory = gitMemory(saved, Boolean(p.file));
  const findInput = InputState.new({ placeholder: t(lang, "git.find") });
  const refInput = InputState.new({ placeholder: t(lang, "git.findRef") });
  findInput.set_value(memory.text);
  return { lang, dark: p.dark, density: p.density, dir: p.dir, project: p.project ?? "", repo: null, file: p.file ?? null,
    findInput, refInput, scroll: VirtualListScrollHandle.new(), handle: cx.focus_handle(),
    flags: memory.flags, filters: memory.filters, paths: memory.paths, order: saved.order ?? "date",
    show: saved.show ?? { refs: true, details: true },
    refs: { picked: memory.filters.branch ?? null, local: [], remote: [], tags: [], open: { local: true, remote: true, tags: false } },
    commits: [], graph: { rows: [], width: 1 }, authors: [], picked: memory.picked, detail: null, diff: null,
    mode: saved.mode ?? "split", split: saved.split ?? 0.5, menu: null, state: "loading", note: null, error: null,
    canCherryPick: false, seq: 0, pickSeq: 0, fileSeq: 0, typed: 0, closed: false };
}

export function closeGit(view) {
  const g = view.gw;
  setShared(GIT_CLOSED, { id: props()?.overlay });
  if (!g) return;
  g.closed = true;
  g.diff?.scroll?.release();
  setShared(GIT_MEMORY, { text: g.findInput.value(), flags: g.flags, filters: g.filters, paths: g.paths,
    order: g.order, show: g.show, picked: g.picked, mode: g.mode, split: g.split });
  for (const key of ["findInput", "refInput", "pathsText", "scroll", "handle"]) g[key]?.release?.();
}

export const gitWindowMethods = {
  ...gitDataMethods,
  ...gitMenuMethods,
  ...gitPathsMethods,
  initGitWindow(cx) {
    const g = this.gw = gitState(props() ?? {}, cx);
    g.findInput.on("change", (_e, cx) => this.gitTyped(cx));
    g.refInput.on("change", (_e, cx) => cx.notify());
    cx.bind_keys([{ keystroke: "cmd-f", action: "pb_git_find", context: "pb_git" },
      { keystroke: "backspace", action: "pb_git_paths_clear", context: "pb_git" },
      ...["pb_git > TextArea", "pb_git > Textarea"].map((context) => ({ keystroke: "cmd-enter", action: "pb_git_paths_text", context })),
      ...["pb_git", "pb_git > Input", "pb_git > TextArea", "pb_git > Textarea"].map((context) => ({ keystroke: "escape", action: "pb_git_escape", context }))]);
    g.findInput.focus();
    this.gitReload(cx);
  },
  gitTyped(cx) {
    const g = this.gw, typed = ++g.typed;
    g.seq++; g.pickSeq++; g.fileSeq++;
    cx.timer.after(HISTORY_TYPING_MS, (cx) => { if (!g.closed && typed === g.typed) this.gitSearch(cx); });
  },
  gitEscape(cx) {
    const g = this.gw;
    if (g.pathTree) g.pathTree = null;
    else if (g.menu) g.menu = null;
    else if (g.diff) { g.diff.scroll?.release(); g.diff = null; g.fileSeq++; }
    else { closeOverlay(props().overlay); return; }
    cx.notify();
  },
  gitSplitStart(e, cx) {
    const p = e.position ?? e;
    this.gw.drag = { y: p.y, split: this.gw.split };
    cx.notify();
  },
  gitSplitMove(e, cx) {
    const g = this.gw;
    if (!g.drag) return;
    const y = (e.position ?? e).y;
    g.split = Math.max(0.2, Math.min(0.8, g.drag.split + (y - g.drag.y) / (g.bodyHeight || 600)));
    cx.notify();
  },
  gitEdit(cx) {
    const g = this.gw;
    if (!g.diff) return;
    const plan = configFileOpen(layout(), `${g.repo}/${g.diff.file.path}`, Date.now());
    if (!plan) { g.note = t(g.lang, "settings.nopanel"); cx.notify(); return; }
    for (const [name, args] of plan.runs) run(name, args);
    setShared(FILES_OPEN, plan.post);
    run(FILES_WAKE);
  },
  gitChange(dir, cx) {
    const g = this.gw;
    if (!g.diff) return;
    g.diff.at = Math.max(0, Math.min(g.diff.changes - 1, g.diff.at + dir));
    g.diff.scroll.scroll_to_item(diffRowIndex(g.diff.blocks, g.diff.at, g.diff.mode), "center");
    cx.notify();
  },
  gitHandlers() {
    const g = this.gw;
    return {
      filter: (key, cx) => this.gitFilter(key, cx), menuPick: (key, value, cx) => this.gitMenuPick(key, value, cx),
      tool: (key, cx) => this.gitTool(key, cx), flag: (key, on, cx) => { g.flags[key] = on; this.gitSearch(cx); },
      clear: (cx) => { g.findInput.set_value(""); this.gitSearch(cx); }, close: () => closeOverlay(props().overlay),
      ref: (name, cx) => { g.refs.picked = name; g.filters.branch = name; this.gitSearch(cx); },
      fold: (key, cx) => { g.refs.open[key] = !g.refs.open[key]; cx.notify(); },
      pick: (id, cx) => this.gitPick(id, cx), file: (path, cx) => this.gitFile(path, cx),
      change: (dir, cx) => this.gitChange(dir, cx), fileStep: (dir, cx) => this.gitFileStep(dir, cx),
      filesMenu: (cx) => this.gitFilter("files", cx),
      edit: (cx) => this.gitEdit(cx),
      mode: (v, cx) => { g.mode = v; if (g.diff) g.diff.mode = v; cx.notify(); },
      settings: (cx) => this.gitFilter("view", cx), closeDiff: (cx) => { g.fileSeq++; g.diff?.scroll?.release(); g.diff = null; g.menu = null; cx.notify(); },
      splitStart: (e, cx) => this.gitSplitStart(e, cx), splitMove: (e, cx) => this.gitSplitMove(e, cx),
      splitEnd: (cx) => { g.drag = null; cx.notify(); }, seen: (end) => { g.seenEnd = end; },
      find: () => g.findInput.focus(), escape: (cx) => this.gitEscape(cx),
      ...this.gitPathsHandlers(),
    };
  },
  renderGit() {
    const g = this.gw;
    const tk = tok(isDark(null, settings()?.dark ?? g.dark), g.density);
    return gitLogView({ ...g, now: Date.now(), menuItems: gitMenuItems(g), pathTree: gitPathsModel(g) }, tk, (key, vars) => t(g.lang, key, vars), this.gitHandlers());
  },
};
