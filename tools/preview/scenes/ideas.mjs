import { InputState, ScrollHandle, TextareaState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, NOW, ago, handlers } from "./kit.mjs";
import { CFG, S } from "./fixtures.mjs";

const TX = text("ideas");
const { ideaRows, ideaWork } = await imp("lib/ideas.js");
const { among, inPlace, placesOf, projectOfPlace } = await imp("lib/ideas-places.js");
const { projectChoices, filterChoices } = await imp("lib/new-session.js");
const { ideasView } = await imp("ui/ideas.js");

const sessionOf = (i) => ({ ...S([null, i.project, i.title, ...i.session]), idea: i.id, ideaAt: 1, tab: "t1" });
const IDEAS = TX.ideas.map((i) => ({ body: "", ...i, projectId: i.project ?? null, at: ago(i.ago) }));
const ROWS = ideaRows(IDEAS, CFG, ideaWork(IDEAS.filter((i) => i.session).map(sessionOf), tr));
const WINDOW = { width: 1132, height: 774 };

function field(placeholder, value = "") {
  const state = InputState.new({ placeholder });
  state.set_value(value);
  return state;
}

function noteField(value) {
  const state = TextareaState.new({ placeholder: tr("ideas.describe") });
  state.set_auto_grow(3, 16);
  state.set_value(value);
  return state;
}

function modelOf({ all = ROWS, place = "all", by = "all", query = "", removed = 0 }) {
  const found = among(all, { query, by }), own = projectOfPlace(CFG, place);
  return { lang: LANG, now: NOW, rows: inPlace(found, place, CFG, NOW), total: all.length, places: placesOf(all, found, { config: CFG, now: NOW, picked: place }),
    place, by, query, target: own?.name ?? TX.target, oneProject: Boolean(own), removed };
}

function uiOf(look, m) {
  const { pick, marked = null, edit = null, lost = false, picking = false, width = WINDOW.width } = look;
  const first = m.rows.find((r) => !r.work) ?? m.rows[0] ?? null;
  return { input: field(tr("ideas.placeholder")), find: field(tr("ideas.find"), m.query), finding: Boolean(m.query), typed: () => false, scroll: ScrollHandle.new(),
    width, placesOpen: false, current: m.rows.find((r) => r.id === pick) ?? first, marked: marked && ROWS.filter((r) => marked.includes(r.id)),
    editing: edit !== null, lost, note: edit === null ? null : noteField(edit),
    picking: picking ? { find: field(tr("new.find.ph")), choices: filterChoices(projectChoices(CFG), "") } : null };
}

const scene = (name, note, look = {}, size = WINDOW) => both(`ideas-${name}`, size, (tk) => ({ about: TX.about, note: TX.notes[note], build: () => {
  const m = modelOf(look);
  return ideasView(m, uiOf({ width: size.width, ...look }, m), tk, tr, handlers());
} }));

const { pick: P, marked } = TX;
const PATRONS = "p:patrons", PRINTS = "p:prints";
scene("list", "many", { pick: P.many });
scene("list_project", "project", { place: PATRONS, pick: P.project });
scene("list_long", "long", { place: PATRONS, pick: P.long });
scene("list_found", "found", { query: TX.query });
scene("list_nothing", "nothing", { query: TX.missing });
scene("list_coordinator", "coordinator", { place: "w:sh", by: "co" });
scene("list_old", "old", { place: "old" });
scene("list_plain", "plain", { place: PATRONS, pick: P.plain });
scene("list_edit", "edit", { place: PATRONS, pick: P.plain, edit: TX.editText });
scene("list_lost", "lost", { place: PATRONS, pick: P.plain, edit: TX.editText, lost: true });
scene("work_waiting", "waiting", { place: "work", pick: P.waiting });
scene("work_working", "working", { place: "work", pick: P.working });
scene("work_done", "done", { place: "work", pick: P.done });
scene("marked", "marks", { place: PRINTS, marked });
scene("marked_move", "move", { place: PRINTS, marked, picking: true });
scene("project_open", "project_open", { place: PATRONS, pick: P.many, picking: true });
scene("removed", "removed", { place: PATRONS, pick: P.many, removed: 5 });
scene("narrow", "narrow", { place: PATRONS, pick: P.long }, { width: 680, height: 640 });
scene("low", "low", { place: PATRONS, pick: P.long }, { width: 900, height: 344 });
scene("empty", "empty", { all: [] });
