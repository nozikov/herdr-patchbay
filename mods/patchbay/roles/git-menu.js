import { DATE_PRESETS } from "../lib/git-log.js";
import { t } from "../lib/i18n.js";

const option = (value, label, selected) => ({ value, label, on: value === selected });
export function gitMenuItems(g) {
  const key = g.menu, all = option(null, t(g.lang, "git.all"), g.filters[key] ?? null);
  if (key === "branch") return [all, ...[...g.refs.local.map((r) => r.name), ...g.refs.remote, ...g.refs.tags].map((v) => option(v, v, g.filters.branch))];
  if (key === "user") return [all, ...g.authors.map((v) => option(v, v, g.filters.user))];
  if (key === "date") return [all, ...DATE_PRESETS.map((v) => option(v, t(g.lang, `git.date.${v}`), g.filters.date))];
  if (key === "sort") return ["date", "topo"].map((v) => option(v, t(g.lang, `git.order.${v}`), g.order));
  if (key === "view") return ["refs", "details"].map((v) => ({ value: v, label: t(g.lang, `git.show.${v}`), on: g.show[v] }));
  return [];
}

export const gitMenuMethods = {
  gitFilter(key, cx) {
    const g = this.gw, open = g.menu === key || g.menu === `${key}-text`;
    g.menu = open ? null : key;
    if (g.menu === "paths") g.handle.focus();
    cx.notify();
  },
  gitMenuPick(key, value, cx) {
    const g = this.gw;
    g.menu = null;
    if (key === "view") { g.show[value] = !g.show[value]; cx.notify(); return; }
    if (key === "sort") g.order = value;
    else g.filters[key] = value;
    this.gitSearch(cx);
  },
  gitTool(key, cx) {
    if (key === "refresh") this.gitReload(cx);
    else if (key === "cherryPick") this.gitCherryPick(cx);
    else this.gitFilter(key, cx);
  },
};
