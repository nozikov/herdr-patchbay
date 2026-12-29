import { imp, both, text, LANG, buildSidebar, sidebarHost, menuScene } from "./kit.mjs";
import { CFG, SESSIONS, SHELLS, VIEW } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";

const TX = text("children");
const { childPeekView } = await imp("ui/children.js");
const NAME = TX.parent;
const WORKING = "working", TASK = "task";
const BASE = [
  { id: "t5s", kind: "terminal", name: "probe-oc", state: WORKING, what: "OpenCode" },
  { id: "t5t", kind: "terminal", name: "probe-pi", state: "done", what: "Pi" },
  { id: "a1", kind: TASK, name: "Builder check of design", state: WORKING }];
const MANY = [...BASE, ...Array.from({ length: 8 }, (_, i) => ({ id: `w${i}`, kind: TASK, name: `Worker ${i + 1}: review part ${i + 1}`, state: WORKING }))];
const withKids = (children) => SESSIONS.map((x) => (x.name === NAME ? { ...x, children } : x));
const kids = (tk, ui = {}, children = BASE) => sidebarHost(tk,
  { tab: "worlds", waiting: 3, pinned: [], worlds: buildSidebar(withKids(children), CFG, "herdr-patchbay", SHELLS, VIEW) }, ui);
const id = SESSIONS.find((x) => x.name === NAME).id;
const open = { openChildren: [id] };
both("sidebar-worlds_children-folded", { ...SBN, height: 300 }, (tk) => ({ build: () => kids(tk) }));
both("sidebar-worlds_children-open", { ...SBN, height: 390 }, (tk) => ({ build: () => kids(tk, open) }));
both("sidebar-worlds_children-hover", { ...SBN, height: 390 }, (tk) => ({ hover: [`pb-c-${id}-t5s`], build: () => kids(tk, { ...open, over: `c:${id}:t5s` }) }));
both("sidebar-worlds_children-more", { ...SBN, height: 560 }, (tk) => ({ build: () => kids(tk, open, MANY) }));
menuScene("menu-child", ["showChild", "-", "closeChild"], "closeChild");
const noop = () => null, PH = { close: noop, open: noop, stop: noop };
both("child-peek_task", { width: 448, estimate: 300 }, (tk) => ({
  build: () => childPeekView({ name: "Builder check of design", state: WORKING, kind: TASK, what: null, parent: NAME,
    task: TX.task, steps: TX.steps, canClose: false }, tk, LANG, PH) }));
