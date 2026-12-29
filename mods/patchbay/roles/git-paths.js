import { TextareaState } from "gpui-base";
import { t } from "../lib/i18n.js";
import { pathTree, togglePath, pathsFromText } from "../lib/git-paths.js";

const samePaths = (a, b) => a.length === b.length && a.every((p) => b.includes(p));

export function gitPathsModel(g) {
  if (!g.pathTree) return null;
  const T = g.pathTree;
  return { rows: pathTree(g.pathOptions ?? [], T), changed: !samePaths(T.checked, g.paths) };
}

export const gitPathsMethods = {
  gitPathsSet(paths, cx) {
    const g = this.gw;
    g.paths = paths;
    g.filters.paths = paths.length ? paths.join("\n") : null;
    g.menu = null;
    g.pathTree = null;
    this.gitSearch(cx);
  },
  gitPathsOpen(kind, cx) {
    const g = this.gw;
    g.menu = null;
    if (kind === "text") {
      g.pathsText?.release?.();
      g.pathsText = TextareaState.new({ placeholder: t(g.lang, "git.paths.hint"), value: g.paths.join("\n") });
      g.menu = "paths-text";
      cx.timer.after(0, () => g.pathsText?.focus());
    } else {
      g.pathTree = { open: {}, checked: [...g.paths] };
      g.handle.focus();
    }
    cx.notify();
  },
  gitPathsText(cx) {
    const g = this.gw;
    if (g.menu === "paths-text" && g.pathsText) this.gitPathsSet(pathsFromText(g.pathsText.value()), cx);
  },
  gitPathsClear(cx) {
    const g = this.gw;
    if (g.menu === "paths" && g.paths.length) this.gitPathsSet([], cx);
  },
  gitTreeFold(path, cx) {
    const T = this.gw.pathTree;
    if (!T) return;
    T.open[path] = !T.open[path];
    cx.notify();
  },
  gitTreeCheck(path, on, cx) {
    const g = this.gw, T = g.pathTree;
    if (!T) return;
    T.checked = togglePath(T.checked, path, on, g.pathOptions ?? []);
    cx.notify();
  },
  gitTreeClose(cx) {
    this.gw.pathTree = null;
    cx.notify();
  },
  gitTreeApply(cx) {
    const T = this.gw.pathTree;
    if (T) this.gitPathsSet(T.checked, cx);
  },
  gitPathsHandlers() {
    return {
      pathsOpen: (kind, cx) => this.gitPathsOpen(kind, cx), pathsClear: (cx) => this.gitPathsClear(cx),
      pathsText: (cx) => this.gitPathsText(cx), treeFold: (path, cx) => this.gitTreeFold(path, cx),
      treeCheck: (path, on, cx) => this.gitTreeCheck(path, on, cx), treeClose: (cx) => this.gitTreeClose(cx),
      treeApply: (cx) => this.gitTreeApply(cx),
    };
  },
};
