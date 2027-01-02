import { InputState, h_flex, v_flex, div } from "../dom-stub.mjs";
import { imp, tr, text, LANG, NOW, ago, handlers } from "./kit.mjs";
import { CFG, S } from "./fixtures.mjs";

export const TX = text("proposal-ideas");
export const W = TX.words;
export const say = (key, params = {}) => W[key].replace(/\{(\w+)\}/g, (_, k) => params[k]);
const { ideaRows, ideaWork, ideaNote } = await imp("lib/ideas.js");
const { snippetOf } = await imp("lib/history.js");
const { formatAge } = await imp("lib/i18n.js");
const { projectChoices, filterChoices } = await imp("lib/new-session.js");
const { projectList } = await imp("ui/new-session.js");
const { signal } = await imp("ui/signal.js");
const { worldMark } = await imp("ui/kit.js");
const { icon } = await imp("ui/icons.js");
const { checkbox } = await imp("ui/controls.js");
export { icon, worldMark, checkbox };
export const { button, searchField, segmented, menuButton } = await imp("ui/controls.js");
export const { groupHead, listBlock, allWorldsMark, kbd } = await imp("ui/kit.js");

const sessionOf = (i) => ({ ...S([null, i.projectId, i.title, ...i.session]), idea: i.id, ideaAt: 1, tab: "t1" });
const IDEAS = TX.ideas.map((i) => ({ ...i, projectId: i.project, at: ago(i.ago) }));
const WORK = ideaWork(IDEAS.filter((i) => i.session).map(sessionOf), tr);
export const ROWS = ideaRows(IDEAS, CFG, WORK);
export const WORLDS = CFG.worlds;
export const idOf = (start) => ROWS.find((r) => r.title.startsWith(start)).id;

const has = (words, query) => words.toLowerCase().includes(query.toLowerCase());
const BY = { all: () => true, me: (r) => !r.byCoordinator, co: (r) => r.byCoordinator };
const placed = (r, place) => {
  if (!place || place === "all") return true;
  if (place === "work") return Boolean(r.work);
  if (place === "none") return r.projectId === null;
  const world = WORLDS.find((w) => w.id === place);
  return world ? world.projects.some((p) => p.id === r.projectId) : r.projectId === place;
};
export const among = (rows, { query = "", by = "all" }) => rows.filter((r) => BY[by](r) && has(`${r.title}\n${r.body}`, query));
export const inPlace = (rows, place) => rows.filter((r) => placed(r, place));
export const placeName = (place) => WORLDS.flatMap((w) => [w, ...w.projects]).find((x) => x.id === place)?.name ?? null;

export const field = (placeholder, value = "") => {
  const state = InputState.new({ placeholder });
  state.set_value(value);
  return state;
};
export const age = (r) => formatAge(LANG, Math.max(0, NOW - r.at));
export const stateColor = (r, tk) => tk.color[{ waiting: "wait", working: "run", done: "done" }[r.work.state] ?? "fg3"];
export const stateWord = (r) => tr(`ideas.note.${ideaNote(r.work.state)}`);

export const mark = (r, tk) => (r.work ? signal(r.work.state, tk, r.work.glyph, r.id)
  : h_flex().size(tk.size.icon).flex_none().items_center().justify_center()
    .child(r.hue == null ? div().size(tk.size.led) : worldMark(r.hue, tk, r.pic)));
export const markOrBox = (r, marks, tk) => (marks
  ? h_flex().size(tk.size.icon).flex_none().items_center().justify_center().child(checkbox(`pb-idea-mark-${r.id}`, marks.includes(r.id), () => {}, tk))
  : mark(r, tk));

export const quiet = (words, tk) => div().text_size(12).text_color(tk.color.fg3).child(words);
export const plainBody = (r) => r.body.replaceAll("**", "").replaceAll(/\n+(- )?/g, " ");
export const hitOf = (words, query) => (query && has(words, query) ? snippetOf(words, [query]) : null);

export const moveList = (tk, chosen = null) => projectList({
  m: { choices: filterChoices(projectChoices(CFG), ""), inputs: { find: field(tr("new.find.ph")) }, list: "project", focus: "find", canCreateProject: false,
    project: chosen ? { id: chosen } : null }, tk, lang: LANG, c: tk.color, h: handlers() });

export const captureField = (tk, { words, focused, height }) => h_flex().h(height).flex_none().px(8).gap(8).items_center().rounded(tk.size.r).bg(tk.color.raise)
  .border_1().border_color(focused ? tk.color.acc : tk.color.raise)
  .child(icon("plus", tk.color.fg3, tk)).child(div().flex_1().min_w(0).truncate().text_size(13).text_color(tk.color.fg3).child(words));

export const keysLine = (words, tk, side = tk.board.pad) => h_flex().h(tk.size.row).flex_none().px(side).items_center().border_t_1().border_color(tk.color.line)
  .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg3).child(words));

export const says = (r, tk) => v_flex().flex_none().gap(2)
  .child(div().text_size(12).line_height("16px").text_color(stateColor(r, tk)).child(stateWord(r)))
  .child(div().whitespace_normal().text_size(13).line_height("20px").text_color(r.work.state === "waiting" ? tk.color.fg : tk.color.fg2).child(r.work.line ?? ""));
