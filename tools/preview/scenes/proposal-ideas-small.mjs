import { h_flex, v_flex, div } from "../dom-stub.mjs";
import { both } from "./kit.mjs";
import { TX, W, say, ROWS, WORLDS, idOf, among, inPlace, placeName, field, age, stateColor, stateWord, markOrBox, mark, quiet, plainBody,
  keysLine, moveList, says, icon, worldMark, button, menuButton, groupHead, kbd } from "./proposal-ideas-parts.mjs";

const WIDTH = 560, PAD = 4, SHOWN = 18, BODY_LINES = 8, LINE = 20, CHARS = 76, INDENT = 24, MOVE_W = 280;

const act = (id, words, opts, tk) => button(`pb-idea-${id}`, words, { onClick() {}, ...opts }, tk);

function row(r, v) {
  const { tk } = v, c = tk.color, on = v.marks?.includes(r.id);
  return h_flex().h(tk.size.row).flex_none().px(PAD).child(h_flex().flex_1().min_w(0).h_full().px(8).gap(8).items_center().rounded(tk.size.r).when(Boolean(on), (x) => x.bg(c.sel))
    .child(v.marks || r.work ? markOrBox(r, v.marks, tk) : div().size(tk.size.icon).flex_none())
    .child(div().flex_1().min_w(0).truncate().font_weight(500).child(r.title))
    .when(r.byCoordinator, (x) => x.child(icon("coordinator", c.fg3, tk).size(tk.size.glyph)))
    .child(div().flex_none().text_size(12).text_color(r.work ? stateColor(r, tk) : c.fg3).child(r.work ? stateWord(r) : age(r))));
}

const isLong = (r) => r.body.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / CHARS)), 0) > BODY_LINES;

function cardBody(r, tk) {
  if (!r.body) return quiet(W.describe, tk);
  return v_flex().flex_none().gap(4)
    .child(div().max_h(BODY_LINES * LINE).overflow_hidden().whitespace_normal().text_size(13).line_height(`${LINE}px`).text_color(tk.color.fg2).child(isLong(r) ? plainBody(r) : r.body))
    .when(isLong(r), (x) => x.child(div().text_size(12).text_color(tk.color.fg3).child(W.whole)));
}

function card(r, v) {
  const { tk } = v, c = tk.color;
  const buttons = h_flex().gap(4).justify_end().child(act("del", W.del, { ghost: true }, tk));
  return div().flex_none().px(PAD).py(2).child(v_flex().p(8).gap(8).rounded(tk.size.rBox).bg(c.side)
    .child(h_flex().gap(8).items_start().child(h_flex().h(LINE).flex_none().items_center().child(mark(r, tk)))
      .child(v_flex().flex_1().min_w(0).child(div().whitespace_normal().line_height(`${LINE}px`).font_weight(600).child(r.title))
        .child(quiet(`${r.project ?? W.none} · ${r.byCoordinator ? W.co : W.mine} · ${age(r)}`, tk))))
    .child(v_flex().ml(INDENT).gap(8).child(cardBody(r, tk)).when(Boolean(r.work), (x) => x.child(says(r, tk)))
      .child(r.work ? buttons.child(act("again", W.again, { ghost: true }, tk)).child(act("go", W.go, {}, tk))
        : buttons.child(act("issue", W.issue, { ghost: true, enabled: Boolean(r.projectId) }, tk)).child(act("start", W.start, {}, tk)))));
}

function groupLine(tk, { name, n, hue = null, folded = false, work = false }) {
  const lead = work ? icon("play", tk.color.fg3, tk) : worldMark(hue, tk);
  return h_flex().h(tk.size.row).flex_none().px(12).gap(8).items_center()
    .child(h_flex().size(tk.size.icon).flex_none().items_center().justify_center().child(lead))
    .child(groupHead(name, { count: n }, tk)).child(div().flex_1()).child(icon(folded ? "chevron-right" : "chevron-down", tk.color.fg3, tk));
}

function groups(rows) {
  const rest = rows.filter((r) => !r.work), work = rows.filter((r) => r.work);
  const projects = WORLDS.flatMap((w) => w.projects.map((p) => ({ id: p.id, name: p.name, hue: w.hue, rows: inPlace(rest, p.id) })));
  return [{ id: "work", name: W.work, work: true, rows: work }, ...projects, { id: "none", name: W.none, rows: inPlace(rest, "none") }].filter((g) => g.rows.length);
}

function body(v) {
  const item = (r) => (!v.marks && r.id === v.picked ? card(r, v) : row(r, v));
  const one = Boolean(placeName(v.place));
  const named = (g) => (one && !g.work ? { ...g, name: W.ideas } : g);
  return groups(v.rows).flatMap((g) => {
    const folded = Boolean(v.open) && !v.open.includes(g.id);
    return [groupLine(v.tk, { ...named(g), n: g.rows.length, folded }), ...(folded ? [] : g.rows.map(item))];
  });
}

function topLine(v) {
  const { tk } = v, c = tk.color, finding = Boolean(v.query);
  const project = placeName(v.place);
  const hint = project ? say("newIn", { project }) : W.newAny;
  return h_flex().h(tk.size.head).flex_none().px(12).gap(8).items_center().border_b_1().border_color(c.line)
    .child(icon(finding ? "search" : "plus", c.fg3, tk))
    .child(div().flex_1().min_w(0).truncate().text_color(finding ? c.fg : c.fg3).child(finding ? field("", v.query).value() : hint))
    .child(finding ? icon("x", c.fg3, tk) : h_flex().gap(6).items_center().child(icon("search", c.fg3, tk)).child(kbd("⌘F", tk)));
}

function filters(v) {
  const { tk } = v, by = { me: W.byMe, co: W.byCo }[v.by] ?? null;
  return h_flex().h(tk.size.head).flex_none().px(6).gap(4).items_center()
    .child(menuButton("pb-ideas-project", W.project, { value: placeName(v.place), onClick() {} }, tk))
    .child(menuButton("pb-ideas-who", W.who, { value: by, onClick() {} }, tk))
    .child(div().flex_1()).child(div().pr(6).font_family(tk.font.mono).text_size(11).font_weight(600).text_color(tk.color.fg3).child(String(v.rows.length)));
}

function marksLine(v) {
  const { tk } = v, n = v.marks.length;
  return h_flex().h(tk.size.head + 8).flex_none().relative().px(12).gap(4).items_center().border_t_1().border_color(tk.color.line)
    .child(div().flex_1().min_w(0).font_weight(600).child(say("marked", { n })))
    .child(act("unmark", W.unmark, { ghost: true }, tk)).child(act("del", say("delN", { n }), { ghost: true }, tk)).child(act("move", W.move, {}, tk));
}

function bottom(v) {
  if (v.marks) return [marksLine(v)];
  return v.rows.length ? [keysLine(v.query ? W.keysFind : W.keysSmall, v.tk, 12)] : [];
}

function smallView(tk, look) {
  const { place = "all", query = "", by = "all", all = ROWS } = look;
  const rows = inPlace(among(all, { query, by }), place);
  const v = { tk, marks: null, ...look, place, query, by, all, rows, picked: look.picked ?? rows.find((r) => !r.work)?.id };
  const c = tk.color, line = (words) => h_flex().h(tk.size.head).flex_none().px(12).items_center().child(quiet(words, tk));
  const empty = all.length ? say("nothing", { q: query }) : W.empty;
  return v_flex().w_full().relative().bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .child(topLine(v)).when(all.length > 0, (x) => x.child(filters(v)))
    .child(rows.length ? v_flex().flex_none().pb(PAD).max_h(SHOWN * tk.size.row).overflow_y_scrollbar().children(body(v)) : line(empty))
    .children(bottom(v))
    .when(Boolean(v.moving), (x) => x.child(div().absolute().right(12).bottom(tk.size.head + 12).w(MOVE_W).child(moveList(tk))));
}

const scene = (name, look) => both(`proposal-ideas-b_${name}`, { width: WIDTH, estimate: 600 }, (tk) => ({ about: TX.about, build: () => smallView(tk, look) }));
const four = ["Повторы", "Чек", "Очередь печати", "Нет тестов"].map(idOf);
scene("1-many", { picked: idOf("Один список") });
scene("2-folded", { open: ["work", "prints"], picked: idOf("Повторы") });
scene("3-project", { place: "patrons", picked: idOf("Проверка возраста") });
scene("4-long", { place: "patrons", picked: idOf("Продление") });
scene("5-found", { query: TX.query });
scene("6-nothing", { query: TX.missing });
scene("7-work", { picked: idOf("Общая очередь") });
scene("8-marks", { place: "prints", marks: four });
scene("9-move", { place: "prints", marks: four, moving: true });
scene("10-empty", { all: [] });
