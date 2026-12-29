import { v_flex, h_flex } from "gpui-base";
import { div, svg } from "gpui-kit";
import { TOTAL, emptyKey } from "../lib.js";
import { icon } from "./look.js";
import { kindOf, kindIcon, kindTone, folderRole, folderTone, shownName, gitTone } from "../kinds.js";

const DEEPEST = 40;

function rowLook(files, entry, path, c) {
  const mark = files.marks[`${files.root}/${path}`];
  if (entry.dir) {
    const role = folderRole(path);
    return { icon: "folder", tone: folderTone(role, c), name: entry.name, color: gitTone(mark, c) };
  }
  const kind = kindOf(entry.name, files.heads?.get(path) ?? null);
  return { icon: kindIcon(kind), tone: kindTone(kind, c), name: shownName(entry.name), color: gitTone(mark, c) };
}

function rowEl(files, entry, path, depth, tk) {
  const c = tk.color, open = files.folders.has(path), look = rowLook(files, entry, path, c), shown = files.openPath === path;
  return h_flex().id(`file-${path}`).h(tk.size.row).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(tk.size.r).cursor_pointer()
    .when(shown, row => row.bg(c.sel)).when(!shown, row => row.hover(s => s.bg(c.raise)))
    .on_click((_e, cx) => entry.dir ? files.toggle(path, cx) : files.open(path))
    .child(entry.dir ? svg(icon(`chevron-${open ? "down" : "right"}`)).size(12).flex_none().text_color(c.fg3) : div().w(12).flex_none())
    .child(svg(icon(look.icon)).size(14).flex_none().text_color(look.tone))
    .child(div().flex_1().min_w(0).truncate().text_color(look.color).child(look.name));
}

export function rowsOf(files, prefix, depth, out, tk) {
  if (out.length >= TOTAL || depth > DEEPEST) return out;
  for (const entry of files.entries.get(prefix) ?? []) {
    if (out.length >= TOTAL) break;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    out.push(rowEl(files, entry, path, depth, tk));
    if (entry.dir && files.folders.has(path)) rowsOf(files, path, depth + 1, out, tk);
  }
  return out;
}

function emptyText(files, T) {
  if (files.error) return files.error.message || T.cannotList;
  return T[emptyKey(files)];
}

export function treeBody(files, tk) {
  const c = tk.color, T = tk.text;
  return v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(rowsOf(files, "", 0, [], tk))
    .when(Boolean(files.error) || !files.entries.get("")?.length, tree => tree.child(div().p(8).text_size(12).text_color(c.fg3).child(emptyText(files, T))))
    .when(files.limited, tree => tree.child(div().p(8).text_size(11).text_color(c.fg3).child(T.limited)));
}
