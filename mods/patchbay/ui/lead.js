import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { tile, glyphOf } from "./signal.js";
import { listBlock } from "./kit.js";
import { button } from "./controls.js";
import { statusRow } from "./sidebar-status.js";
import { lineFrom, quiet } from "./status-parts.js";
import { railTile } from "./rail.js";
import { railSession } from "../lib/rail.js";

const ROW_PAD = 8;
const ROW_GAP = 8;
const NAME_LINE = 20;
const WORDS_LINE = 16;
const ABOVE = 4;
const RAIL_BELOW_LEAD = 4;
const NO_TINT = "free";
const GLYPH = glyphOf({ coordinator: true });
const MISSING_WORDS = { none: "status.lead.sub", starting: "status.lead.starting", looking: "status.lead.looking" };

function missingRow(v, { kind, worldId, hasTab }) {
  const { tk, c, tr, handlers } = v;
  const title = tr(kind === "none" ? "status.lead.none" : "sidebar.coordinator");
  const press = (_e, cx) => handlers.coordinator(worldId, cx);
  return h_flex().id("pb-lead-missing").h(tk.size.row2).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center()
    .child(tile("idle", tk, GLYPH))
    .child(v_flex().flex_1().min_w(0).justify_center()
      .child(div().h(NAME_LINE).truncate().text_size(13).font_weight(500).text_color(c.fg2).child(title))
      .child(div().h(WORDS_LINE).truncate().text_size(12).text_color(quiet(v)).child(tr(MISSING_WORDS[kind]))))
    .when(kind === "none", (x) => x.child(button("pb-lead-start", tr("status.lead.start"), { onClick: press }, tk)))
    .when(Boolean(hasTab), (x) => x.cursor_pointer().hover((h) => h.bg(c.raise)).on_click(press));
}

export function leadBlock(v) {
  const { lead } = v.model;
  if (!lead) return [];
  const row = lead.kind === "row" ? statusRow(v, lead.row, NO_TINT, false) : missingRow(v, lead);
  return [v_flex().id("pb-lead").flex_none().pt(ABOVE).child(listBlock([row], { fill: lead.group === "waiting" ? v.waitTint : null, lineFrom: lineFrom(v) }, v.tk))];
}

export function railLead(lead, tk, handlers) {
  if (lead?.kind !== "row") return [];
  return [v_flex().id("pb-rail-lead").flex_none().pt(RAIL_BELOW_LEAD).child(railTile(railSession(lead.row), tk, handlers))];
}
