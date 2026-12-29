import { v_flex, h_flex, Editor } from "gpui-base";
import { div, svg } from "gpui-kit";
import { MONO, icon } from "./look.js";
import { kindOf, kindIcon, kindTone, shownName, gitTone } from "../kinds.js";
import { switcher, markdownBody } from "./markdown.js";
import { pageBody, pageButtons } from "./page.js";
import { isTestPath } from "../lib/search.js";
import { changeCounter, changePopup } from "./changes.js";
import { undoLine } from "./undo-line.js";

export const LOOKUP = Object.freeze({ width: 680, name: 200, line: 36, pad: 4, list: 400, edge: 12, gap: 2 });

export function lookupHeight(count, size) {
  return size.head + Math.min(LOOKUP.list, count * size.dense + 2 * LOOKUP.pad) + size.dense;
}

export function placeLookup(click, area, count, size) {
  const width = Math.min(LOOKUP.width, area.width - 2 * LOOKUP.edge), height = lookupHeight(count, size);
  const x = Math.max(LOOKUP.edge, Math.min(click.x, area.width - width - LOOKUP.edge));
  const below = click.lineBottom + LOOKUP.gap, fits = below + height <= area.height - LOOKUP.edge;
  return { x, y: fits ? below : Math.max(LOOKUP.edge, click.lineTop - height - LOOKUP.gap), width };
}

const chevron = (c) => svg(icon("chevron-right")).size(12).flex_none().text_color(c.fg3);

function crumbs(tab, tk) {
  const c = tk.color, parts = tab.rel.split("/"), name = parts.pop(), kind = kindOf(name, tab.head);
  const folders = parts.flatMap((p, i) => [div().flex_none().child(p), chevron(c).id(`code-crumb-${i}`)]);
  return h_flex().flex_1().min_w(0).gap(4).items_center().overflow_hidden().text_size(12).text_color(c.fg3)
    .child(div().flex_none().text_color(c.fg2).child(tab.project)).child(chevron(c))
    .children(folders)
    .child(svg(icon(kindIcon(kind))).size(14).flex_none().text_color(kindTone(kind, c)))
    .child(div().flex_none().truncate().font_weight(500).text_color(gitTone(tab.mark, c)).child(shownName(name)));
}

function head(tab, tk) {
  return h_flex().id("code-head").h(tk.size.head).flex_none().px(12).gap(8).items_center().bg(tk.color.panel)
    .child(crumbs(tab, tk))
    .when(Boolean(tab.changes?.length) && !tab.view, x => x.child(changeCounter(tab, tk)))
    .when(Boolean(tab.page) && tab.view === "preview", x => x.children(pageButtons(tab, tk)))
    .when(Boolean(tab.view), x => x.child(switcher(tab, tk)));
}

const fileName = (path) => path.split("/").pop();

function snippet(hit, tk) {
  const c = tk.color, line = hit.text.trimStart(), at = line.indexOf(hit.word), end = at + hit.word.length;
  const part = (s, on) => div().flex_none().whitespace_nowrap().when(on, x => x.font_weight(700).text_color(c.fg)).child(s);
  return h_flex().flex_1().min_w(0).overflow_hidden().font_family(MONO).text_size(12).text_color(c.fg2)
    .when(at < 0, x => x.child(part(line, false)))
    .when(at >= 0, x => x.child(part(line.slice(0, at), false)).child(part(hit.word, true)).child(part(line.slice(end), false)));
}

function hitRow(tab, hit, n, tk) {
  const c = tk.color, on = tab.lookup.at === n, kind = kindOf(fileName(hit.path)), test = isTestPath(hit.path);
  return h_flex().id(`code-hit-${n}`).h(tk.size.dense).flex_none().px(8).gap(12).items_center().rounded(tk.size.r).cursor_pointer()
    .when(on, x => x.bg(c.sel)).when(!on && test && Boolean(tk.tint?.add), x => x.bg(tk.tint.add))
    .when(!on, x => x.hover(s => s.bg(c.raise)))
    .on_click((_e, cx) => tab.jump(hit, cx))
    .child(h_flex().w(LOOKUP.name).flex_none().gap(8).items_center().min_w(0)
      .child(svg(icon(kindIcon(kind))).size(14).flex_none().text_color(test ? c.done : kindTone(kind, c)))
      .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(c.fg).child(fileName(hit.path))))
    .child(div().w(LOOKUP.line).flex_none().font_family(MONO).text_size(12).text_color(c.fg3).child(String(hit.line)))
    .child(snippet(hit, tk));
}

function lookupHead(tab, tk) {
  const c = tk.color, T = tk.text, L = tab.lookup, defs = L.kind === "defs";
  const count = L.searching ? "" : (defs ? T.lookupDefsCount : T.lookupUsagesCount).replace("{n}", String(L.hits.length));
  return h_flex().h(tk.size.head).flex_none().px(12).gap(6).items_center().border_b_1().border_color(c.lineSoft ?? c.line)
    .when(defs, x => x.child(div().flex_1().min_w(0).truncate().font_weight(600).child(T.lookupDefs.replace("{word}", L.word))))
    .when(!defs, x => x.child(div().flex_none().font_weight(600).child(L.word))
      .child(div().flex_1().min_w(0).truncate().text_color(c.fg3).child(T.lookupUsagesIn.replace("{file}", L.owner ?? ""))))
    .child(div().flex_none().text_size(12).text_color(c.fg3).child(count));
}

function lookupFoot(tab, tk) {
  const hit = tab.lookup.hits[tab.lookup.at ?? 0];
  return h_flex().h(tk.size.dense).flex_none().px(12).items_center().border_t_1().border_color(tk.color.lineSoft ?? tk.color.line)
    .text_size(11).text_color(tk.color.fg3).child(div().flex_1().min_w(0).truncate().child(hit?.path ?? ""));
}

function emptyText(lookup, text) {
  if (lookup.searching) return text.searching;
  return lookup.failed ? text.searchFailed : text.nothingFound;
}

function lookupView(tab, tk) {
  const c = tk.color, L = tab.lookup;
  return v_flex().id("code-lookup").absolute().top(L.y).left(L.x).w(L.width ?? LOOKUP.width)
    .rounded(tk.size.rBox).border_1().border_color(c.line).bg(c.panel).text_size(13).text_color(c.fg).overflow_hidden()
    .on_mouse_down_out((_e, cx) => tab.closeLookup(cx))
    .child(lookupHead(tab, tk))
    .child(v_flex().id("code-lookup-list").p(LOOKUP.pad).max_h(LOOKUP.list).overflow_y_scrollbar()
      .when(L.hits.length > 0, x => x.children(L.hits.map((h, n) => hitRow(tab, h, n, tk))))
      .when(L.hits.length === 0, x => x.child(lookupNote(emptyText(L, tk.text), tk))))
    .child(lookupFoot(tab, tk));
}

function lookupNote(text, tk) {
  return h_flex().h(tk.size.dense).flex_none().px(8).items_center().text_color(tk.color.fg3).child(text);
}

function bodyOf(tab, tk) {
  const c = tk.color, T = tk.text;
  if (tab.view === "preview" && !tab.fileError) return tab.page ? pageBody(tab, tk) : markdownBody(tab, tk);
  if (tab.code) {
    return v_flex().id("code-editor").flex_1().min_h(0).on_mouse_up("left", (e, cx) => tab.mouseUp(e, cx))
      .child(Editor.new(tab.code).flex_1().min_h(0));
  }
  return div().p(12).text_color(c.fg3).child(tab.fileError ? T[tab.fileError] : T.loadingFile);
}

export function codeTabView(tab, tk, body = bodyOf(tab, tk)) {
  const c = tk.color;
  return v_flex().id("code-tab").relative().size_full().min_h(0).overflow_hidden().bg(c.panel).text_color(c.fg).text_size(13)
    .on_size_change((size) => tab.resize(size))
    .on_key_down((e, cx) => tab.keyDown(e, cx))
    .child(head(tab, tk))
    .child(body)
    .when(Boolean(tab.change), x => x.child(changePopup(tab, tk)))
    .when(Boolean(tab.undo), x => x.child(undoLine(tab, tk)))
    .when(Boolean(tab.lookup), x => x.child(lookupView(tab, tk)));
}
