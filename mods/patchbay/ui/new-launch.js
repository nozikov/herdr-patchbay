import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { accessNote } from "../lib/launch.js";
import { field, select, option, listBox, box, listWidthOf } from "./new-session.js";

const MONO = "JetBrains Mono";
const OWN = "own";
const PAIR_GAP = 12;

const levelText = (lang, id) => {
  const key = `new.effort.${id}`;
  const s = t(lang, key);
  return s === key ? id : s;
};

const flagText = (v, flag) => div().flex_1().min_w(0).flex().justify_end().truncate().font_family(v.tk.font?.mono ?? MONO).text_size(12)
  .text_color(v.c.fg3).child(flag);

const ownText = (v, effective, open) => (effective && !open
  ? [div().flex_none().child(effective), div().flex_1().min_w(0).truncate().text_color(v.c.fg3).child(t(v.lang, "new.launch.fromSettings"))]
  : [div().flex_1().min_w(0).truncate().child(t(v.lang, "new.launch.own")),
    ...(effective ? [div().flex_none().text_color(v.c.fg3).child(effective)] : [])]);

function permSelect(v, l) {
  const row = (p) => [div().flex_none().child(t(v.lang, `new.perm.${p.id}`)), flagText(v, p.flag)];
  const on = l.perms.find((p) => p.id === l.perm) ?? l.perms[0];
  return select(v, "pb-new-perm", row(on), {
    open: v.m.list === "perm", which: "perm",
    list: () => listBox(v, l.perms.map((p) => option(v, `pb-new-perm-${p.id}`, p.id === on.id, row(p),
      (_e, cx) => v.h.pickPerm(p.id, cx))), listWidthOf(v.m.width)),
  });
}

function modelSelect(v, l) {
  const shown = l.models.find((x) => x.id === l.model);
  const rows = [{ id: OWN, name: null }, ...l.models];
  const text = (x, inList) => (x.id === OWN ? ownText(v, l.ownModel, inList) : [div().flex_1().min_w(0).truncate().child(x.name)]);
  return select(v, "pb-new-model", text(shown ?? rows[0]), {
    open: v.m.list === "model", which: "model",
    list: () => listBox(v, rows.map((x) => option(v, `pb-new-model-${x.id}`, x.id === (shown?.id ?? OWN), text(x, true),
      (_e, cx) => v.h.pickModel(x.id === OWN ? null : x.id, cx))), listWidthOf(v.m.width)),
  });
}

function effortSelect(v, l) {
  const rows = [OWN, ...l.efforts];
  const on = l.efforts.includes(l.effort) ? l.effort : OWN;
  const text = (id, inList) => (id === OWN ? ownText(v, l.ownEffort ? levelText(v.lang, l.ownEffort) : null, inList)
    : [div().flex_1().min_w(0).truncate().child(levelText(v.lang, id))]);
  return select(v, "pb-new-effort", text(on), {
    open: v.m.list === "effort", which: "effort", anchor: "top_right",
    list: () => listBox(v, rows.map((id) => option(v, `pb-new-effort-${id}`, id === on, text(id, true),
      (_e, cx) => v.h.pickEffort(id === OWN ? null : id, cx))), listWidthOf(v.m.width)),
  });
}

const column = (el) => div().flex_1().min_w(0).child(el);

function accessRows(v, key) {
  return key ? [div().text_size(12).text_color(v.c.fg3).child(t(v.lang, key, { agent: v.m.agent.name }))] : [];
}

export function launchPart(v) {
  const l = v.m.launch;
  const { lang } = v;
  if (!l) return accessRows(v, accessNote(v.m.agent?.key));
  const effort = l.efforts.length ? effortSelect(v, l) : null;
  const pair = h_flex().gap(PAIR_GAP).child(column(field(v, t(lang, "new.model"), modelSelect(v, l))))
    .child(column(field(v, t(lang, "new.effort"), effort
      ?? box(v, "pb-new-effort", false).opacity(0.5).child(div().flex_1().min_w(0).truncate().text_color(v.c.fg3)
        .child(t(lang, "new.effort.none"))))));
  return [field(v, t(lang, "new.perm"), permSelect(v, l)), pair];
}
