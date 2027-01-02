import { h_flex, v_flex, div, TextView } from "../dom-stub.mjs";
import { both } from "./kit.mjs";
import { TX, W, say, ROWS, WORLDS, idOf, among, inPlace, placeName, field, age, stateColor, stateWord, markOrBox, mark, quiet, plainBody, hitOf,
  moveList, captureField, keysLine, says, icon, worldMark, button, searchField, segmented, menuButton, groupHead, listBlock, allWorldsMark } from "./proposal-ideas-parts.mjs";

const SIZE = { width: 1132, height: 774 };
const PLACES_W = 212, LIST_W = 440, FIND_W = 320, CHIP_MAX = 130, INDENT = 24, PANE_PAD = 16, NAMES_FROM = 32, MOVE_W = 280;

const count = (n, tk) => div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(600).text_color(tk.color.fg3).child(n ? String(n) : "");
const cell = (child, tk) => h_flex().size(tk.size.icon).flex_none().items_center().justify_center().child(child);

function placeRow(tk, { id, name, n, on, lead = null, indent = 0, strong = false }) {
  const c = tk.color;
  return h_flex().id(`pb-ideas-place-${id}`).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r)
    .when(on, (x) => x.bg(c.sel)).when(indent > 0, (x) => x.pl(8 + indent)).when(Boolean(lead), (x) => x.child(cell(lead, tk)))
    .child(div().flex_1().min_w(0).truncate().font_weight(on || strong ? 600 : 500).text_color(strong || on ? c.fg : c.fg2).child(name))
    .child(count(n, tk));
}

function places(tk, rows, place, all) {
  const n = (p) => inPlace(rows, p).length;
  const row = (id, name, more) => placeRow(tk, { id, name, n: n(id), on: id === place, ...more });
  const used = (id) => inPlace(all, id).length > 0;
  return v_flex().w(PLACES_W).flex_none().h_full().min_h(0).overflow_y_scrollbar()
    .child(row("all", W.all, { lead: allWorldsMark(WORLDS.map((w) => w.hue), tk) }))
    .when(used("work"), (x) => x.child(row("work", W.work, { lead: icon("play", tk.color.fg3, tk) })))
    .children(WORLDS.filter((w) => used(w.id)).map((w) => v_flex().flex_none().mt(8)
      .child(row(w.id, w.name, { strong: true, lead: worldMark(w.hue, tk, w.pic) }))
      .children(w.projects.filter((p) => used(p.id)).map((p) => row(p.id, p.name, { indent: INDENT })))))
    .when(used("none"), (x) => x.child(div().h(8).flex_none()).child(row("none", W.none, { lead: div() })));
}

function chip(r, tk) {
  const hue = r.hue == null ? null : tk.channel(r.hue);
  return h_flex().h(16).max_w(CHIP_MAX).flex_none().px(6).items_center().rounded(4).bg(hue ? tk.tint.halo(hue) : tk.color.raise)
    .text_size(11).font_weight(500).text_color(hue ?? tk.color.fg2).child(div().truncate().child(r.project ?? W.none));
}

const hitLine = (hit, tk) => h_flex().flex_1().min_w(0).whitespace_nowrap().overflow_hidden().child(div().flex_none().child(hit.before))
  .child(div().flex_none().font_weight(600).text_color(tk.color.fg).child(hit.match)).child(div().flex_1().min_w(0).truncate().child(hit.after));

function ideaRow(r, v) {
  const { tk } = v, c = tk.color, on = v.marks ? v.marks.includes(r.id) : r.id === v.picked;
  const soft = on ? c.fg2 : c.blockQuiet;
  const hit = hitOf(plainBody(r), v.query);
  return h_flex().id(`pb-idea-${r.id}`).h(tk.size.row2).flex_none().px(8).gap(8).items_start().pt(4).when(on, (x) => x.bg(c.sel))
    .child(h_flex().h(20).flex_none().items_center().child(markOrBox(r, v.marks, tk)))
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().h(20).gap(6).items_center()
        .child(div().flex_1().min_w(0).truncate().font_weight(on ? 600 : 500).child(r.title))
        .when(r.byCoordinator, (x) => x.child(icon("coordinator", soft, tk).size(tk.size.glyph)))
        .child(div().flex_none().text_size(11).text_color(r.work ? stateColor(r, tk) : soft).child(r.work ? stateWord(r) : age(r))))
      .child(h_flex().h(18).gap(6).items_center().text_size(12).text_color(soft)
        .when(v.chips, (x) => x.child(chip(r, tk)))
        .child(hit ? hitLine(hit, tk) : div().flex_1().min_w(0).truncate().child(plainBody(r)))));
}

const head = (words, n, tk) => h_flex().h(tk.board.colHead).flex_none().px(14).items_center().child(groupHead(words, { count: n }, tk));
const block = (rows, v) => listBlock(rows.map((r) => ideaRow(r, v)), { lineFrom: NAMES_FROM }, v.tk);
const section = (words, rows, v) => (rows.length ? [head(words, rows.length, v.tk), block(rows, v)] : []);

function nothing(v) {
  const words = v.all.length ? say("nothing", { q: v.query }) : W.empty;
  return [h_flex().h(v.tk.size.row).flex_none().px(14).items_center().child(quiet(words, v.tk))];
}

function list(v) {
  const rest = v.rows.filter((r) => !r.work), work = v.rows.filter((r) => r.work);
  const parts = [...section(v.query ? W.found : W.ideas, rest, v), ...section(W.work, work, v)];
  const project = v.chips ? null : placeName(v.place);
  return v_flex().w(LIST_W).flex_none().h_full().min_h(0)
    .child(div().px(6).pb(4).flex_none().child(captureField(v.tk, { words: project ? say("newIn", { project }) : W.newAny, focused: !v.query && !v.marks, height: v.tk.size.head })))
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(parts.length ? parts : nothing(v)));
}

const act = (id, words, opts, tk) => button(`pb-idea-${id}`, words, { onClick() {}, ...opts }, tk);
const paneBox = (tk) => v_flex().flex_1().min_w(0).h_full().min_h(0).rounded(tk.size.rBox).bg(tk.color.side).overflow_hidden();
const paneFoot = (tk) => h_flex().h(tk.board.head).flex_none().px(PANE_PAD).gap(4).items_center().border_t_1().border_color(tk.color.line);

function paneButtons(r, tk) {
  const foot = paneFoot(tk).child(act("del", W.del, { ghost: true }, tk)).child(div().flex_1());
  if (r.work) return foot.child(act("again", W.again, { ghost: true }, tk)).child(act("go", W.go, { primary: true }, tk));
  return foot.child(act("issue", W.issue, { enabled: Boolean(r.projectId) }, tk)).child(act("start", W.start, { primary: true }, tk));
}

function pane(r, v) {
  const { tk } = v, c = tk.color;
  return paneBox(tk).child(v_flex().flex_1().min_h(0).p(PANE_PAD).gap(12).overflow_y_scrollbar()
    .child(h_flex().flex_none().gap(8).items_center().child(mark({ ...r, work: null }, tk))
      .child(menuButton("pb-idea-project", r.project ?? W.none, { open: false, onClick() {} }, tk).ml(-6))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(`${r.byCoordinator ? W.co : W.mine} · ${age(r)}`)))
    .child(div().flex_none().whitespace_normal().text_size(14).line_height("20px").font_weight(600).child(r.title))
    .when(Boolean(r.work), (x) => x.child(div().flex_none().p(8).rounded(tk.size.r).bg(c.block).child(says(r, tk))))
    .child(r.body ? div().flex_none().text_size(13).line_height("20px").text_color(c.fg).child(TextView.markdown("pb-idea-body", r.body)) : quiet(W.describe, tk)))
    .child(paneButtons(r, tk));
}

function marksPane(v) {
  const { tk } = v, rows = v.rows.filter((r) => v.marks.includes(r.id));
  const line = (r) => h_flex().h(tk.size.row).flex_none().gap(8).items_center().child(mark(r, tk))
    .child(div().flex_1().min_w(0).truncate().child(r.title)).child(div().max_w(CHIP_MAX).flex_none().truncate().text_size(12).text_color(tk.color.fg3).child(r.project ?? W.none));
  return paneBox(tk).relative()
    .child(v_flex().flex_1().min_h(0).p(PANE_PAD).gap(8).child(groupHead(say("marked", { n: rows.length }), {}, tk))
      .child(v_flex().flex_none().children(rows.map(line))))
    .when(v.moving, (x) => x.child(div().absolute().right(PANE_PAD).bottom(tk.board.head + 4).w(MOVE_W).child(moveList(tk))))
    .child(paneFoot(tk).child(act("del", say("delN", { n: rows.length }), { ghost: true }, tk)).child(div().flex_1())
      .child(act("unmark", W.unmark, { ghost: true }, tk)).child(act("move", W.move, {}, tk)));
}

function top(v) {
  const { tk } = v, B = tk.board;
  return h_flex().h(B.head).flex_none().px(B.pad).gap(B.gap).items_center()
    .child(div().flex_none().text_size(16).font_weight(600).child(W.title))
    .child(searchField("pb-ideas-find", field(W.find, v.query), { width: FIND_W, hint: "⌘F", onClear() {} }, tk))
    .child(segmented("pb-ideas-by", [["all", W.byAll], ["me", W.byMe], ["co", W.byCo]], v.by, () => {}, tk))
    .child(div().flex_1()).child(icon("x", tk.color.fg3, tk));
}

function keysOf(v, current) {
  if (v.marks) return W.keysMarks;
  if (v.query) return W.keysFind;
  return current?.work ? W.keysWork : W.keysList;
}

function right(v, current) {
  if (v.marks) return marksPane(v);
  return current ? pane(current, v) : div().flex_1();
}

function bigView(tk, look) {
  const { place = "all", query = "", by = "all", all = ROWS } = look;
  const found = among(all, { query, by }), rows = inPlace(found, place);
  const order = [...rows.filter((r) => !r.work), ...rows.filter((r) => r.work)];
  const current = order.find((r) => r.id === look.picked) ?? order[0] ?? null;
  const v = { tk, marks: null, ...look, place, query, by, all, rows, picked: current?.id, chips: !WORLDS.some((w) => w.projects.some((p) => p.id === place)) };
  const c = tk.color;
  return v_flex().size_full().overflow_hidden().rounded(tk.size.rBox).border_1().border_color(c.line).bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .child(top(v))
    .child(h_flex().flex_1().min_h(0).pl(12).pr(tk.board.pad).pb(12).gap(8).items_start().child(places(tk, found, place, all)).child(list(v)).child(right(v, current)))
    .when(Boolean(current), (x) => x.child(keysLine(keysOf(v, current), tk)));
}

const scene = (name, look) => both(`proposal-ideas-a_${name}`, SIZE, (tk) => ({ about: TX.about, build: () => bigView(tk, look) }));
const five = ["Повторы", "Чек", "Очередь печати", "Нет тестов", "Шлюз молчит"].map(idOf);
scene("1-many", { picked: idOf("Один список") });
scene("2-project", { place: "patrons", picked: idOf("Проверка возраста") });
scene("3-long", { place: "patrons", picked: idOf("Продление") });
scene("4-found", { query: TX.query });
scene("5-nothing", { query: TX.missing });
scene("6-coordinator", { by: "co", place: "sh" });
scene("7-work", { place: "work", picked: idOf("Общая очередь") });
scene("8-marks", { place: "prints", marks: five });
scene("9-move", { place: "prints", marks: five, moving: true });
scene("10-empty", { all: [] });
