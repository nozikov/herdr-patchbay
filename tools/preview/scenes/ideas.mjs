import { InputState, ScrollHandle, TextareaState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, NOW, ago, handlers } from "./kit.mjs";
import { CFG, S } from "./fixtures.mjs";

const TX = text("ideas");
const { ideaRows, ideaWork } = await imp("lib/ideas.js");
const { ideasView } = await imp("ui/ideas.js");
const startedFromIdea = (id, s) => ({ ...s, idea: id, ideaAt: 1, tab: "t1" });
const idea = ({ ago: min, session, ...rest }) => ({ ...rest, at: ago(min), ...(session ? { session: startedFromIdea(rest.id, S(session)) } : {}) });
const LIST = TX.ideas.map(idea);
const rows = ideaRows(LIST, CFG, ideaWork(LIST.filter((i) => i.session).map((i) => i.session), tr));
const m = { lang: LANG, now: NOW, rows };
const ui = (id, over = {}) => ({ input: InputState.new({ placeholder: tr("ideas.placeholder") }), scroll: ScrollHandle.new(), editing: false, note: null, current: rows.find((r) => r.id === id) ?? null, ...over });
const note = (v) => { const st = TextareaState.new({ placeholder: tr("ideas.describe") }); st.set_auto_grow(3, 10); st.set_value(v); return st; };
const ABOUT = TX.about, N = TX.notes;
const WINDOW = { width: 448, estimate: 420 };
const scene = (name, said, id, over) => both(`ideas-list${name}`, WINDOW, (tk) => ({ about: ABOUT, note: said,
  build: () => ideasView(m, ui(id, over), tk, tr, handlers()) }));
scene("", N.list, "p1");
scene("_described", N.described, "p2");
scene("_edit", N.edit, "p1", { editing: true, note: note(N.editText) });
scene("_coordinator", N.byCoordinator, "p5");
scene("_waiting", N.waiting, "w1");
scene("_working", N.working, "w2");
scene("_done", N.done, "w3");
both("ideas-empty", { width: 448, estimate: 80 }, (tk) => ({ note: N.empty,
  build: () => ideasView({ ...m, rows: [] }, ui(null), tk, tr, handlers()) }));

const { projectChoices, filterChoices } = await imp("lib/new-session.js");
const MOVE = TX.move;
const picking = (query) => {
  const find = InputState.new({ placeholder: tr("new.find.ph") });
  find.set_value(query);
  return { find, choices: filterChoices(projectChoices(CFG), query) };
};
const moving = (name, said, id, over, estimate) => both(`ideas-project${name}`, { ...WINDOW, estimate }, (tk) => ({ note: said,
  build: () => ideasView(m, ui(id, over), tk, tr, handlers()) }));
const HEIGHT = { card: 434, open: 626, found: 506 };
moving("", MOVE.notes.card, "p3", {}, HEIGHT.card);
moving("_open", MOVE.notes.open, "p3", { picking: picking("") }, HEIGHT.open);
moving("_found", MOVE.notes.found, "p3", { picking: picking(MOVE.query) }, HEIGHT.found);
moving("_none", MOVE.notes.none, "p4", {}, HEIGHT.card);
