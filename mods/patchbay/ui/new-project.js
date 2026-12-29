import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { worldMark, worldCell, somePic } from "./kit.js";
import { field, input, select, option, listBox, windowButton, listWidthOf } from "./new-session.js";

export function createPart(v) {
  const { c, tk, lang, h } = v;
  const cr = v.m.create;
  const worlds = () => listBox(v, cr.worlds.map((w) => option(v, `pb-new-w-${w.id}`, !cr.worldNew && w.id === cr.world?.id,
    [worldCell(w, somePic(cr.worlds), tk), div().truncate().child(w.name)], (_e, cx) => h.pickWorld(w.id, cx)))
    .concat([option(v, "pb-new-w-create", cr.worldNew, [icon("plus", c.fg2, tk), div().truncate().child(t(lang, "new.world.new"))],
      (_e, cx) => h.createWorld(cx))]), listWidthOf(v.m.width));
  const world = cr.worldNew
    ? input(v, "wname", false, worldMark(cr.hue, tk))
    : select(v, "pb-new-world", [worldMark(cr.world?.hue ?? null, tk, cr.world?.pic), div().flex_1().min_w(0).truncate().child(cr.world?.name ?? "")],
      { open: cr.list === "world", which: "world", list: worlds });
  const folder = h_flex().gap(4)
    .child(input(v, "folder", true).flex_1())
    .child(windowButton(v, "pb-new-folder-change", t(lang, "new.folder.change"), { onClick: (_e, cx) => h.changeFolder(cx) }));
  const there = cr.there == null ? true : t(lang, cr.there ? "new.folder.there" : "new.folder.made");
  return [
    field(v, t(lang, "new.project.name"), input(v, "pname")),
    field(v, t(lang, "new.world"), world),
    field(v, t(lang, "new.folder"), folder, there === true ? null : there),
  ];
}
