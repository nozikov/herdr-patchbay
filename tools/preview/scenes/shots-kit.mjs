import { tokens, scenes, imp, modImp, view, cx0, text, HOME, publishedUi, parseConfig, buildSidebar, buildStatus, sidebarHost, t } from "./kit.mjs";
import { resetHost, h_flex, v_flex, div } from "../dom-stub.mjs";
import { S } from "./fixtures.mjs";
import { tabsHost, paneHead } from "./tabs.mjs";

const TX = text("shots-window");
const { brandView } = await imp("ui/brand.js");
const { withAsks } = await imp("lib/owner-asks-count.js");
const { STRIPE } = await modImp("patchbay-tabs", "stripe.js");
const { default: Files } = await modImp("patchbay-files", "main.js");
const { buttonView: portsButton } = await modImp("patchbay-ports", "ui/button.js");

export const EN = "en";
export const DARK = tokens(true, "normal");
export const CODE = `${HOME}/code`;
export const CONFIG = parseConfig(JSON.stringify(TX.config), HOME);
export const SIDEBAR_WIDTH = 288;
const BRAND_HEIGHT = 46, STATUS_HEIGHT = 28, PORTS_WIDTH = 50, SHEET_GAP = 8, LINE_HEIGHT = 20;
const say = (key, params) => t(EN, key, params);

export function shot(name, size, build) {
  scenes.push({ name: `shot-${name}-dark`, bg: DARK.color.panel, backdrop: DARK.color.panel, ...size, build });
}

const MODEL = "claude-opus-5-6";
const said = (record) => (record.type === "assistant" ? { ...record, message: { ...record.message, model: MODEL } } : record);
export const logOf = (records) => records.map((record, i) => ({ off: i * 1000, kind: "J", data: JSON.stringify(said(record)) }));

export function withHeights(chat, measured) {
  for (const [id, height] of Object.entries(measured ?? {})) chat.heights.set(id.slice(3), height);
  return chat;
}

const folder = (name) => ({ name, dir: true });
const plain = (name) => ({ name, dir: false });
const entriesOf = (tree) => new Map(Object.entries(tree).map(([path, names]) =>
  [path, names.map((name) => (name.endsWith("/") ? folder(name.slice(0, -1)) : plain(name)))]));

export function filesPanel({ project, tree, marks }) {
  const root = `${CODE}/${project}`;
  resetHost({ shared: { "patchbay.ui": publishedUi(DARK, true, null, EN) }, home: HOME,
    spaces: [{ id: "sp1", active: true, folder: root, machine: null }], focused: { pane: "p1", tab: "tab1", terminal: "t1" },
    panes: [{ pane: "p1", cwd: root }] });
  const key = JSON.stringify({ cwd: root, on: null, space: "sp1" });
  return view(Files, { context: { key, cwd: root, on: null }, root, on: null, entries: entriesOf(tree),
    folders: new Set(Object.keys(tree).filter(Boolean)), pending: new Set(),
    marks: Object.fromEntries(Object.entries(marks).map(([path, mark]) => [`${root}/${path}`, mark])),
    missed: false, limited: false, loading: false, error: null, h: null }).render(cx0);
}

const COORDINATOR = say("sidebar.coordinator");
const sessionOf = ([world, project, name, state, minutes, over], i) => {
  const s = S([world, project, name || COORDINATOR, state, minutes, { cwd: `${CODE}/${project ?? world}`, ...over }]);
  return { ...s, id: `shot${i}`, tab: `tab${i + 1}`, program: { ...s.program, ...(s.coordinates ? { coordinator: true } : {}) } };
};
export const SESSIONS = TX.sessions.map(sessionOf);
export const COORDINATOR_NAME = COORDINATOR;

export function sidebarColumn(asks) {
  const sessions = withAsks(SESSIONS, asks), project = TX.current;
  const worlds = buildSidebar(sessions, CONFIG, project, [], { asks });
  const waiting = buildStatus(sessions, CONFIG, { t: say }).count;
  return v_flex().w(SIDEBAR_WIDTH).h_full().flex_none().bg(DARK.color.side)
    .child(div().h(BRAND_HEIGHT).flex_none().child(brandView({ rail: false, mac: false }, DARK, say, { jump() {}, toggle() {} })))
    .child(v_flex().flex_1().min_h(0).overflow_hidden().child(sidebarHost(DARK, { tab: "worlds", by: "state", waiting, worlds }, { project }, EN)));
}

const NODES = [{ id: "stripe" }, { id: "files" }, { id: "changes" }];
const COUNTS = { "patchbay.tasks.state": { pub: Date.now() + 1, badge: TX.newTasks }, "patchbay.ideas": { count: TX.ideas } };
export function tabsPart(sessions, more = {}) {
  const site = { lang: EN, config: CONFIG, project: TX.current, root: `${CODE}/${TX.current}`, spareTabs: [] };
  return tabsHost(DARK, true, { site, sessions, nodes: NODES, ...more }).render(cx0);
}

function statusRow(sessions) {
  const host = { spaces: [{ id: "sp1", active: true, name: TX.current, branch: "main", tabs: [] }] };
  return h_flex().h(STATUS_HEIGHT).flex_none()
    .child(div().flex_1().min_w(0).h_full().child(tabsPart(sessions, { props: { status: true }, host })))
    .child(div().w(PORTS_WIDTH).flex_none().h_full().child(portsButton({ own: TX.ports }, DARK, EN, { open() {}, anchor() {} })));
}

const sheet = (body) => v_flex().h_full().min_w(0).rounded(DARK.size.rBox).bg(DARK.color.panel).overflow_hidden().child(body);

export function workArea(sessions, body, { panel = null, side = null, sideWidth = 0 } = {}) {
  const bar = tabsPart(sessions, { panel });
  const stripe = tabsPart(sessions, { panel, props: { stripe: true }, more: COUNTS, fields: { start: 0 } });
  const cards = h_flex().flex_1().min_h(0).gap(SHEET_GAP).pl(SHEET_GAP).child(sheet(body).flex_1())
    .when(Boolean(side), (row) => row.child(sheet(side).w(sideWidth).flex_none()));
  return h_flex().flex_1().min_w(0).h_full().bg(DARK.color.side)
    .child(v_flex().flex_1().min_w(0).h_full()
      .child(div().h(DARK.size.head).flex_none().child(bar)).child(cards).child(statusRow(sessions)))
    .child(v_flex().w(STRIPE.width).h_full().flex_none().child(stripe));
}

const lineView = ([words, tone]) => div().h(LINE_HEIGHT).flex_none().whitespace_nowrap().text_color(DARK.color[tone ?? "fg2"]).child(words || " ");
const terminal = (lines) => v_flex().flex_1().min_h(0).overflow_hidden().px(12).py(8).font_family("JetBrains Mono").text_size(12)
  .children(lines.map(lineView));

export function paneWithHead({ program, status, folder: at, hovered = false, lines }) {
  const head = paneHead(DARK, true, { program, status, cwd: `${CODE}/${at}` }, hovered, EN);
  return v_flex().size_full().bg(DARK.color.panel).child(div().h(DARK.size.head).flex_none().child(head)).child(terminal(lines));
}
