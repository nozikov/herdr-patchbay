import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { setShared } from "herdr";
import { adapterFor } from "../agents/index.js";
import { contextPct } from "../quote.js";
import { sessionRows } from "../live.js";
import { say } from "../phrases.js";
import { isAway } from "../chat/slate-watch.js";
import { MENU_ACT } from "../chat/shared.js";
import { BOX_TEXT_PX, ACT_PAD } from "./look.js";
import { textActBox } from "./bar.js";

const INFO_GAP = 12;

const sessionRow = (chat) => (chat.addr ? sessionRows().find((r) => r.address === chat.addr) ?? null : null);

function cleanSlateRow(chat, meta) {
  const limit = adapterFor(chat.kind)?.cleanSlateAt?.(meta) ?? null;
  if (limit === null || !Number.isFinite(meta.used) || meta.used < limit) return null;
  const row = sessionRow(chat);
  return row?.cleanSlate === true ? row : null;
}

function contextShare(chat, meta) {
  const dflt = chat.dflts?.[`${chat.machine ?? ""}|${chat.kind}`];
  const window = adapterFor(chat.kind)?.window?.(meta, dflt, chat.t?.foreground?.argv ?? []);
  return contextPct(meta.used, window ?? null);
}

function request(name, id) {
  if (typeof id === "string" && id) setShared(MENU_ACT, { name, kind: "session", id, at: Date.now() });
}

function versionPart(tk, { id, update }) {
  return h_flex().id("pb-chat-version").flex_none().gap(INFO_GAP - ACT_PAD).items_center().child(div().flex_none().child(say(tk.text, "update.new", update)))
    .child(textActBox(tk.text["update.now"], tk, { strong: true }).id("pb-chat-update").flex_none()
      .on_click((_e, cx) => { cx?.stop_propagation?.(); request("updateNow", id); }));
}

function contextPart(chat, tk, pct, row) {
  const used = pct === null ? null : div().flex_none().child(say(tk.text, "context", { pct }));
  if (!row) return used;
  return h_flex().flex_none().gap(INFO_GAP - ACT_PAD).items_center().when(Boolean(used), (el) => el.child(used))
    .child(textActBox(say(tk.text, "cleanSlate"), tk, { strong: true }).id("pb-chat-clean-slate").flex_none()
      .on_click((_e, cx) => { cx?.stop_propagation?.(); request("cleanSlate", row.id); }));
}

export const infoLineMethods = {
  infoLine(tk) {
    if (this.side) return null;
    const meta = this.conv?.meta ?? {};
    const pct = contextShare(this, meta);
    const word = meta.mode?.key ? tk.text[meta.mode.key] : undefined;
    const row = cleanSlateRow(this, meta);
    const own = sessionRow(this), newer = own?.update && !isAway(this.addr) ? own : null;
    if (pct === null && !word && !row && !newer) return null;
    const c = tk.color;
    return h_flex().id("pb-chat-info").w_full().px(BOX_TEXT_PX).pt(4).gap(INFO_GAP).items_center().text_size(11.5).text_color(c.fg3)
      .when(pct !== null || Boolean(row), (el) => el.child(contextPart(this, tk, pct, row)))
      .when(Boolean(word), (el) => el.child(div().flex_none().text_color(meta.mode.free ? c.wait : c.fg3).child(word)))
      .when(Boolean(newer), (el) => el.child(versionPart(tk, newer)));
  },
};
