import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { REPO, makeCx, v_flex, div } from "../dom-stub.mjs";

export const P = (f) => resolve(REPO, "mods/patchbay", f);
export const imp = (f) => import(P(f));
export const { tokens } = await imp("lib/tokens.js");
export const { parseConfig } = await imp("lib/config.js");
export const { buildSidebar, buildStatus } = await imp("lib/tree.js");
export const { t } = await imp("lib/i18n.js");
export const { sidebarView } = await imp("ui/sidebar.js");
export const { railView } = await imp("ui/rail.js");
export const { taskCard } = await imp("ui/tasks.js");
export const { worktreesView } = await imp("ui/worktrees.js");
export const { groupRows } = await imp("lib/worktrees.js");
export const { railModel } = await imp("lib/rail.js");

export const LANG = "ru";
export const tr = (k, p) => t(LANG, k, p);
export const HOME = "/Users/me";
export const NOW = Date.UTC(2026, 10, 11, 12, 0, 0);
Date.now = () => NOW;
export const ago = (min) => NOW - min * 60000;
const VARS = process.env.PREVIEW_THEME === "vars";
export function varsTk(tk) {
  return { ...tk, color: Object.fromEntries(Object.keys(tk.color).map((k) => [k, `var(--${k})`])),
    tint: { wait: "var(--tint-wait)", run: "var(--tint-run)", pad: "var(--tint-pad)", add: "color-mix(in srgb, var(--done) 14%, transparent)", del: "color-mix(in srgb, var(--wait) 14%, transparent)", found: "color-mix(in srgb, var(--run) 30%, transparent)", foundNow: "color-mix(in srgb, var(--run) 60%, transparent)", ringWait: "var(--tint-ring-wait)", ringDone: "var(--tint-ring-done)", halo: (c) => `color-mix(in srgb, ${c} 20%, transparent)`,
      diffAdd: "color-mix(in srgb, var(--done) 30%, transparent)", diffMod: "color-mix(in srgb, var(--unread) 30%, transparent)", diffGone: "color-mix(in srgb, var(--fg3) 30%, transparent)",
      diffAddWord: "color-mix(in srgb, var(--done) 45%, transparent)", diffModWord: "color-mix(in srgb, var(--unread) 45%, transparent)" },
    channel: (hue) => `var(--ch-${hue})` };
}
const THEMES = VARS ? [["vars", false, "neutral"]]
  : [["dark", true], ["light", false, "warm"], ["neutral", false, "neutral"]];

export const scenes = [];
export function both(name, base, sceneFieldsFor) {
  for (const [theme, dark, light] of THEMES) {
    const tk0 = tokens(dark, base.density ?? "normal", light);
    const tk = VARS ? varsTk(tk0) : tk0;
    const s = sceneFieldsFor(tk, dark);
    scenes.push({ ...base, ...s, name: `${name}-${theme}`, bg: s.bg ?? base.bg?.(tk) ?? tk.color.panel, backdrop: tk.color.canvas });
  }
}

export const handlers = () => new Proxy({}, { get: () => () => {} });
const ON_APP_PAD = 16;
export const onAppWidth = (width) => width + 2 * ON_APP_PAD + 2;
export const onApp = (tk, view, hang) => v_flex().p(ON_APP_PAD).bg(tk.color.side)
  .child(v_flex().border_1().border_color(tk.color.line).child(view)).child(div().h(hang));
export const modImp = (mod, f) => import(resolve(REPO, "mods", mod, f));
export const view = (Cls, fields) => Object.assign(Object.create(Cls.prototype), fields);
export const cx0 = makeCx();

export const ROOT = `${HOME}/IdeaProjects/herdr-patchbay`;
export const text = (name) => JSON.parse(readFileSync(new URL(`../text/${name}.json`, import.meta.url), "utf8")
  .replaceAll("{home}", HOME).replaceAll("{root}", ROOT));

const { worldFilter } = await imp("lib/world-filter.js");
export const { sidebarRoot } = await imp("ui/sidebar-root.js");
export const sidebarHost = (tk, model, ui = {}, lang = LANG) => sidebarRoot(tk)
  .children(sidebarView({ world: worldFilter([], { worlds: model.worlds.filter((w) => w.id) }, null).world, ...model }, { now: NOW, project: "herdr-patchbay", hoveredProject: null, hovered: null, editing: null, ...ui },
    tk, lang, handlers()));

export const { sessionMenuView, moveMenuView } = await imp("ui/menu.js");
export const { MENU, moveRows, menuHeight, rowsHeight } = await imp("lib/menu.js");
export const menuScene = (name, items, hoveredItem, moreSceneFields = {}, ui = {}) => both(name, { width: MENU.width, height: menuHeight(items, tokens(false).size.row) },
  (tk) => ({ ...moreSceneFields, build: () => sessionMenuView({ handle: null, items, at: hoveredItem, ...ui }, tk, LANG, handlers()) }));

export const { tabsUi, tabsShare, tabPlaces } = await imp("lib/tabs.js");
export const publishedUi = (tk, dark, config = null, lang = LANG) => tabsUi(tk, dark, lang, config);
export const measuredScene = (viewWithHeights) => (tk, dark) => ({ build: (measured) => {
  const c = viewWithHeights(tk, dark);
  if (measured) for (const [id, h] of Object.entries(measured)) c.heights.set(id.slice(3), h);
  return c.render(cx0);
} });
