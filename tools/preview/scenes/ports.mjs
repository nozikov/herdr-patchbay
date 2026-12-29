import { imp, both, text, handlers, LANG, modImp, publishedUi } from "./kit.mjs";
import { h_flex, v_flex, div } from "../dom-stub.mjs";
import { CFG, SESSIONS } from "./fixtures.mjs";

const D = text("ports");
const PORTS_MOD = "patchbay-ports";
const { portsView } = await modImp(PORTS_MOD, "ui/ports.js");
const { buttonView } = await modImp(PORTS_MOD, "ui/button.js");
const { popupModel, popupHeight, countsOf } = await modImp(PORTS_MOD, "lib/model.js");
const { glyphOf } = await imp("lib/glyph.js");

const HUES = new Map(CFG.worlds.map((w) => [w.id, w.hue]));
const folderOf = (world, project) => CFG.worlds.find((w) => w.id === world)?.projects.find((p) => p.id === project)?.folder ?? null;
const WORKTREES = "/worktrees";
const WORLDS = CFG.worlds.map((w) => ({ ...w, projects: w.projects.map((p) => ({ ...p, worktreeRoots: [`${WORKTREES}/${p.id}`] })) }));
const tabOf = (name) => `tab-${name}`;
const pidOf = (row) => 40000 + row.id.charCodeAt(0);

function sessionsOf() {
  const tabs = {};
  const terminals = [];
  for (const g of D.groups) {
    for (const r of g.rows.filter((x) => x.session && !tabs[tabOf(x.session)])) {
      const s = SESSIONS.find((x) => x.name === r.session);
      tabs[tabOf(r.session)] = { name: r.session, state: s?.state ?? "idle", glyph: glyphOf(s?.program), hue: HUES.get(g.world) ?? null };
      terminals.push({ address: r.id, title: r.session, labels: { "herdr.tab": tabOf(r.session) }, program: { agent: true },
        foreground: { pid: pidOf(r) - 1000, cwd: r.worktree ? `${WORKTREES}/${g.project}/${r.worktree}` : folderOf(g.world, g.project) } });
    }
  }
  return { tabs, terminals };
}

function ownerOf(g, r) {
  if (r.session) return { kind: "session", tab: tabOf(r.session) };
  if (g.outside) return { kind: "outside", folder: r.folder };
  return { kind: "project", world: g.world, project: g.project };
}

const OWN = D.groups.flatMap((g) => g.rows.flatMap((r) => r.ports.map((port) => ({ pid: pidOf(r), port, what: r.what, command: r.what.split(" ")[0], owner: ownerOf(g, r) }))));
const APPS = (shown) => D.apps.flatMap((a, i) => a.ports.slice(0, shown).map((port) => ({ pid: 50000 + i, port, what: a.name, command: a.name, owner: { kind: "app", name: a.name } })));
const AGENT_PID = 60000;
const AGENTS = D.agents.map((a, i) => ({ pid: AGENT_PID + i, port: a.port, what: a.agent, command: a.agent, name: a.agent, owner: { kind: "agent", name: a.agent, tab: tabOf(a.session) } }));
const { tabs: OWNER_TABS, terminals: TERMINALS } = sessionsOf();
const TABS = { ...Object.fromEntries(D.agents.map((a) => [tabOf(a.session), { name: a.session, state: "idle", glyph: null, hue: null }])), ...OWNER_TABS };
const model = ({ own = OWN, shown = Infinity, open = null, over = null } = {}) =>
  popupModel({ ports: [...own, ...AGENTS, ...APPS(shown)], tabs: TABS, worlds: WORLDS, terminals: TERMINALS, open, over });
const rowIdOf = (row, port) => `${pidOf(row)}:${port}`;
const [FIRST] = D.groups[0].rows;
const FIRST_ID = rowIdOf(FIRST, FIRST.ports[0]);

const WINDOW = { width: 420 };
const popupScene = (name, note, estimate, look) => both(name, { ...WINDOW, estimate, bg: (tk) => tk.color.side }, (tk) => ({ about: D.about, note,
  height: popupHeight(model(look), tk.size), hover: look.over ? [`pb-port-${look.over}`] : [], build: () => portsView(model(look), tk, LANG, handlers()) }));

popupScene("ports", D.note.main, 690, { over: FIRST_ID });
const FIRST_OWN = OWN.filter((p) => p.owner.tab === tabOf(FIRST.session));
const APP_ID = `50000:${D.apps[0].ports[0]}`;
popupScene("ports_apps", D.note.apps, 660, { own: FIRST_OWN, shown: 2, open: "apps", over: APP_ID });
popupScene("ports_agents", D.note.agents, 640, { own: FIRST_OWN, open: "agents", over: `${AGENT_PID + 1}:${D.agents[1].port}` });
popupScene("ports_empty", D.note.empty, 130, { own: [] });

const { statusView } = await modImp("patchbay-tabs", "status.js");
const PLACE_W = 720, PLACE_H = 740, STATUS_H = 28, POPUP_GAP = 8, BUTTON_W = 50;
const statusRow = (tk, dark) => h_flex().h(STATUS_H).flex_none()
  .child(div().flex_1().min_w(0).h_full().child(statusView({ tk, c: tk.color, text: publishedUi(tk, dark).text }, { machine: null, branch: "main" })))
  .child(div().w(BUTTON_W).flex_none().h_full().child(buttonView(countsOf([...OWN, ...AGENTS, ...APPS(Infinity)]), tk, LANG, handlers())));
both("ports-place", { width: PLACE_W, height: PLACE_H, bg: (tk) => tk.color.canvas }, (tk, dark) => ({ about: D.placeAbout, note: D.note.status,
  build: () => v_flex().size_full().bg(tk.color.canvas)
    .child(h_flex().flex_1().min_h(0).items_end().justify_end().px(POPUP_GAP).pb(POPUP_GAP / 2)
      .child(div().w(WINDOW.width).h(popupHeight(model(), tk.size)).flex_none().rounded(tk.size.rBox).border_1().border_color(tk.color.line).overflow_hidden()
        .child(portsView(model(), tk, LANG, handlers()))))
    .child(statusRow(tk, dark)) }));
