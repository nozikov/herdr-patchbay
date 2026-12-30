import { div } from "gpui-kit";
import { t } from "../lib/i18n.js";
import { LEVELS } from "../lib/priority.js";
import { priorityIcon } from "./priority.js";
import { field, select, option, listBox, listWidthOf } from "./new-session.js";

const row = (v, level) => [priorityIcon(level, v.tk), div().flex_1().min_w(0).truncate().child(t(v.lang, `priority.${level}`))];

export function priorityField(v) {
  const { level, task } = v.m.priority;
  const chosen = select(v, "pb-new-level", row(v, level), {
    open: v.m.list === "level", which: "level",
    list: () => listBox(v, LEVELS.map((id) => option(v, `pb-new-level-${id}`, id === level, row(v, id), (_e, cx) => v.h.pickLevel(id, cx))), listWidthOf(v.m.width)),
  });
  return field(v, t(v.lang, "new.priority"), chosen, task ? t(v.lang, "new.priority.fromTask", { task }) : undefined);
}
