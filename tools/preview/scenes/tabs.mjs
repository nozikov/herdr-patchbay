import { resetHost, h_flex, v_flex } from "../dom-stub.mjs";
import { modImp, view, cx0, both, text, tokens, HOME, ROOT, LANG, publishedUi, tabsShare, tabPlaces } from "./kit.mjs";
import { CFG, SESSIONS } from "./fixtures.mjs";

const TX = text("tabs");
const TABS_MOD = "patchbay-tabs";
const PROJECT = "herdr-patchbay";
const ZSH = { shell: true, key: "zsh", name: "zsh" };
const { default: Tabs } = await modImp(TABS_MOD, "main.js");
const BOOT = Date.now();
export const TAB_SESSIONS = SESSIONS.filter((s) => s.worldId === "os" && s.projectId === PROJECT && s.state !== "sleeping")
  .map((s, i) => ({ ...s, tab: `tab${i + 1}` }));
const OWN_SITE = { lang: LANG, config: CFG, project: PROJECT, root: ROOT, spareTabs: [{ id: "tab9", name: "tb9", active: false, status: "idle", settled: false },
  { id: "tab10", name: TX.oldTab, active: false, status: "idle", settled: true }] };
export function tabsHost(tk, dark, { site = OWN_SITE, panel = null, shownAndNextInWorktree = false, sessions = TAB_SESSIONS, fields = {}, props = {}, nodes = [], host = {}, more = {} } = {}) {
  const shownAt = sessions.findIndex((s) => s.shown);
  const tree = `${HOME}/.herdr/worktrees/herdr-patchbay/feat/folder-tabs`;
  const placed = sessions.map((s, i) => (shownAndNextInWorktree && (i === shownAt || i === shownAt + 1) ? { ...s, cwd: tree, branch: "feat/folder-tabs" } : s));
  const shells = site.spareTabs.length ? [{ tab: "tab9", cwd: site.root, projectId: site.project }] : [];
  const tabs = [
    ...sessions.map((s, i) => ({ id: s.tab, name: `tb${i + 1}`, active: s.shown, status: "idle", settled: false })),
    ...site.spareTabs,
  ];
  resetHost({ props,
    shared: { "patchbay.ui": publishedUi(tk, dark, null, site.lang), "patchbay.tabs": { boot: BOOT, tabs: tabsShare(sessions, site.config, tk.channel),
      places: tabPlaces(placed, shells, site.config) },
      "workspace.panels": ["files", "changes"], ...more },
    spaces: [{ id: "sp1", active: true, name: site.project, tabs }],
    panes: [...sessions.map((s) => ({ pane: `p-${s.tab}`, tab: s.tab, program: { agent: true, key: s.agent, name: s.agent === "codex" ? "Codex" : "Claude Code", icon: `icons/${s.agent}.svg` } })),
      { pane: "p-tab9", tab: "tab9", program: ZSH }],
    window: { platform: "macos", titlebar: "none", fullscreen: false, buttons: false },
    layout: { id: "root", traffic_lights: [12, 12], children: [{ id: "sidebar", size: { px: 288 } },
      { id: "panel", hidden: !panel }, { id: "panel-body", active: panel ?? "files" }, ...nodes] },
    ...host,
  });
  return view(Tabs, { start: BOOT, pressed: null, panels: {}, measured: null, sentWidth: null, space: "sp1", widths: {}, strip: 0, offset: 0, ...fields });
}
export const TABS_SIZE = { width: 1440 - 288 - 92, height: 36, bg: (tk) => tk.color.side };
both("tabs-bar", TABS_SIZE, (tk, dark) => ({ build: () => tabsHost(tk, dark).render(cx0) }));
both("tabs-bar_worktree", TABS_SIZE, (tk, dark) => ({ build: () => tabsHost(tk, dark, { shownAndNextInWorktree: true }).render(cx0) }));
both("tabs-bar_files-open", TABS_SIZE, (tk, dark) => ({ build: () => tabsHost(tk, dark, { panel: "files" }).render(cx0) }));
const TAB_W = 200;
const FIRST_MORE_TAB = 11;
const SEEN_TABS = 3;
const { LIST, listHeight } = await modImp(TABS_MOD, "list.js");
const MANY = [...TAB_SESSIONS, ...TX.more.map((name, i) => ({ ...TAB_SESSIONS[i % TAB_SESSIONS.length], name, shown: false,
  state: "idle", tab: `tab${FIRST_MORE_TAB + i}` }))];
const overflowing = (tk, dark, props = {}) => tabsHost(tk, dark, { sessions: MANY, props,
  fields: { widths: Object.fromEntries(MANY.map((x) => [x.tab, TAB_W])), strip: SEEN_TABS * TAB_W, at: MANY[5].tab } });
both("tabs-bar_overflow", { ...TABS_SIZE, hover: ["tab-list"] }, (tk, dark) => ({ note: TX.notes.overflow, build: () => overflowing(tk, dark).render(cx0) }));
const SEEN = 4;
const HIDDEN = [...MANY.slice(SEEN).map((x) => x.tab), "tab9"];
both("tabs-list", { width: LIST.width, height: listHeight(HIDDEN.length, tokens(false).size.row) }, (tk, dark) => ({ note: TX.notes.list,
  build: () => overflowing(tk, dark, { list: true, overlay: "o1", hidden: HIDDEN }).render(cx0) }));
both("tabs-bar_hover-tab", { ...TABS_SIZE, hover: [`tab-${TAB_SESSIONS[0].tab}`] }, (tk, dark) => ({ build: () => tabsHost(tk, dark).render(cx0) }));

const STRIPE_NODES = [{ id: "stripe" }, { id: "files" }, { id: "changes" }];
const { STRIPE, TIP, tipView } = await modImp(TABS_MOD, "stripe.js");
const STRIPE_WINDOW_H = 260;
const HOVERED_AT = 1;
const stripeWindow = (tk, dark, tip) => {
  const top = tabsHost(tk, dark, { panel: "files", nodes: STRIPE_NODES }).render(cx0);
  const stripe = tabsHost(tk, dark, { panel: "files", nodes: STRIPE_NODES, props: { stripe: true } }).render(cx0);
  const tipTop = (tk.size.head - STRIPE.button) / 2 + HOVERED_AT * (STRIPE.button + STRIPE.gap) + (STRIPE.button - tk.size.row) / 2;
  return h_flex().size_full().relative().bg(tk.color.side)
    .child(v_flex().flex_1().min_w(0).h_full().child(h_flex().h(TABS_SIZE.height).flex_none().child(top)).child(v_flex().flex_1().bg(tk.color.panel)))
    .child(v_flex().w(STRIPE.width).h_full().flex_none().child(stripe))
    .when(tip, (x) => x.child(h_flex().absolute().top(tipTop).right(STRIPE.width + 1 + TIP.gap).w(TIP.width).h(tk.size.row)
      .child(tipView({ tk, c: tk.color }, publishedUi(tk, dark).text.changes))));
};
both("tool-stripe", { width: TABS_SIZE.width + STRIPE.width, height: STRIPE_WINDOW_H, hover: ["stripe-changes"] }, (tk, dark) => ({ note: TX.notes.stripe,
  build: () => stripeWindow(tk, dark, false) }));
both("tool-stripe_tip", { width: TABS_SIZE.width + STRIPE.width, height: STRIPE_WINDOW_H, hover: ["stripe-changes"] }, (tk, dark) => ({
  note: TX.notes.stripeTip, build: () => stripeWindow(tk, dark, true) }));

const { default: Pane } = await modImp("patchbay-pane", "main.js");
export const PANE_SIZE = { width: 760, height: 36, bg: (tk) => tk.color.panel };
export const claude = { agent: true, key: "claude", name: "Claude Code", icon: "icons/claude.svg", tint: false };
export function paneHead(tk, dark, p, hovered = false, lang = LANG) {
  resetHost({ shared: { "patchbay.ui": publishedUi(tk, dark, null, lang) }, props: { pane: "p1" }, home: HOME,
    panes: [{ pane: "p1", terminal: "t1", tab: "tab1", cwd: ROOT, zoomed: false, ...p }] });
  return view(Pane, { hovered }).render(cx0);
}
both("pane-header-working", PANE_SIZE, (tk, d) => ({ build: () => paneHead(tk, d, { program: claude, status: "working" }) }));
both("pane-header-blocked", PANE_SIZE, (tk, d) => ({ build: () => paneHead(tk, d, { program: claude, status: "blocked" }) }));
both("pane-header-done_hover", PANE_SIZE, (tk, d) => ({ build: () => paneHead(tk, d, { program: claude, status: "done" }, true) }));
both("pane-header-shell", PANE_SIZE, (tk, d) => ({ build: () => paneHead(tk, d, { terminal: "t2", program: ZSH,
  title: "npm test — zsh", status: "idle", cwd: `${ROOT}/mods/patchbay` }) }));
