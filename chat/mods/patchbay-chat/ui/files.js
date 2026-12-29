import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { icon, CHAR_W } from "./look.js";
import { kindOf, kindIcon, kindTone } from "../code-open/kinds.js";
import { designPx } from "../zoom.js";
import { pictureRoom } from "./picture-look.js";

export const CHIP_H = 28, CHIP_PY = 4, FINDER_CELL = 22;
const CHIP_NAME_MAX = 280, NOTE_MAX = 240, CHIP_GAP = 6, CHIP_PX = 8, FINDER_PR = 3, MORE_PX = 4;
const TIP_GAP = 4, TIP_PX = 8, TIP_PY = 4, TIP_LINE_H = 16;
const TABLE = /\.(?:xlsx?|csv|tsv|numbers|ods)$/i;
const CODE_ICONS = "mods/patchbay-code/icons";

function lookOf(chip, c) {
  if (chip.dir) return { path: icon("folder"), color: c.fg2 };
  if (TABLE.test(chip.src)) return { path: icon("kind-table"), color: c.done };
  const kind = kindOf(chip.src.split("/").pop());
  return { path: `${CODE_ICONS}/${kindIcon(kind)}.svg`, color: kindTone(kind, c) };
}

export const hasFinder = (chip) => !chip.dir && !chip.away && !chip.url;
const awayWords = (chip, tk) => (chip.away ? say(tk.text, "file.on", { machine: chip.away }) : "");
const quietWords = (chip, tk) => chip.note ?? awayWords(chip, tk);
const quietGap = (chip) => (chip.glued ? 0 : CHIP_GAP);
const noteRoom = (chip) => Math.min(NOTE_MAX, chip.note.length * CHAR_W);
const labelOf = (chip) => (chip.line ? `${chip.name}:${chip.line}` : chip.name);
const widthKey = (chip) => `${labelOf(chip)}|${chip.dir ? "d" : ""}|${chip.away ?? ""}|${chip.note ?? ""}`;

export function chipWidth(chat, chip) {
  const kept = chat.chipWidths?.get(widthKey(chip));
  if (kept) return kept;
  const quiet = chip.url ? noteRoom(chip) : quietWords(chip, chat.tk).length * CHAR_W;
  return Math.ceil(Math.min(pictureRoom(chat), 2 * CHIP_PX + chat.tk.size.icon + CHIP_GAP + Math.min(CHIP_NAME_MAX, labelOf(chip).length * CHAR_W)
    + (quiet ? quiet + quietGap(chip) : 0) + (hasFinder(chip) ? CHIP_GAP + FINDER_CELL + FINDER_PR - CHIP_PX : 0)));
}

export function chipLines(chat, chips, room) {
  const lines = [];
  let left = 0;
  for (const chip of chips) {
    const w = chipWidth(chat, chip);
    if (!lines.length || left < w) { lines.push([]); left = room; }
    lines.at(-1).push(chip);
    left -= w + CHIP_GAP;
  }
  return lines;
}

const inZone = (x, from, w) => x >= from && x <= from + w;

export function chipAt(chat, row, x) {
  let from = 0;
  for (const chip of row.chips) {
    const w = chipWidth(chat, chip);
    if (inZone(x, from, w)) return { chip, from, finder: hasFinder(chip) && x >= from + w - FINDER_CELL - FINDER_PR };
    from += w + CHIP_GAP;
  }
  const more = say(chat.tk.text, "more", { n: row.more }).length * CHAR_W + 2 * MORE_PX;
  return row.more > 0 && inZone(x, from, more) ? { more: true } : null;
}

function measuredChip(chat, chip, cx, width) {
  chat.chipWidths ??= new Map();
  const w = Math.ceil(designPx(width));
  if (!w || chat.chipWidths.get(widthKey(chip)) === w) return;
  chat.chipWidths.set(widthKey(chip), w);
  cx.notify();
}

const lights = (chat) => !chat.linkTip?.open;

function linkChip({ chat, tk, pre, measuring }, chip) {
  const c = tk.color, open = chat.linkTip?.open && chat.linkTip.url === chip.url;
  return h_flex().id(`${pre}chip-${widthKey(chip)}`).h(CHIP_H).flex_none().max_w(pictureRoom(chat)).overflow_hidden().px(CHIP_PX).items_center().rounded(tk.size.r)
    .bg(open ? c.sel : c.raise).cursor_pointer().when(lights(chat), (el) => el.hover((s) => s.bg(c.sel)))
    .when(measuring, (el) => el.on_size_change((size, cx) => measuredChip(chat, chip, cx, size.width)))
    .child(svg(icon("globe")).size(tk.size.icon).flex_none().mr(CHIP_GAP).text_color(c.fg2))
    .child(div().max_w(CHIP_NAME_MAX).min_w(0).truncate().text_size(12.5).font_weight(500).text_color(c.fg).child(chip.name))
    .when(Boolean(chip.note), (el) => el.child(div().ml(quietGap(chip)).max_w(NOTE_MAX).min_w(0).truncate().text_size(12).text_color(c.fg3).child(chip.note)));
}

function chipEl(d, chip) {
  return chip.url ? linkChip(d, chip) : fileChip(d, chip);
}

function fileChip({ chat, tk, pre, measuring }, chip) {
  const c = tk.color, away = awayWords(chip, tk), look = lookOf(chip, c);
  return h_flex().id(`${pre}chip-${widthKey(chip)}`).h(CHIP_H).flex_none().pl(CHIP_PX).pr(hasFinder(chip) ? FINDER_PR : CHIP_PX).gap(CHIP_GAP).items_center().rounded(tk.size.r).bg(c.raise)
    .when(measuring, (el) => el.on_size_change((size, cx) => measuredChip(chat, chip, cx, size.width)))
    .when(!away, (el) => el.cursor_pointer().when(lights(chat), (lit) => lit.hover((s) => s.bg(c.sel))))
    .child(svg(look.path).size(tk.size.icon).flex_none().text_color(away ? c.fg3 : look.color))
    .child(div().max_w(CHIP_NAME_MAX).truncate().text_size(12.5).text_color(away ? c.fg2 : c.fg).child(labelOf(chip)))
    .when(Boolean(away), (el) => el.child(div().flex_none().text_size(12).text_color(c.fg3).child(away)))
    .when(hasFinder(chip), (el) => el.child(h_flex().size(FINDER_CELL).flex_none().items_center().justify_center().rounded(tk.size.r)
      .text_color(c.fg3).hover((s) => s.text_color(c.fg)).child(svg(icon("folder")).size(tk.size.icon))));
}

export function filesRow(d) {
  const { x, tk, col, g } = d;
  return col(h_flex().w_full().h(CHIP_H).items_center().gap(CHIP_GAP).children(x.chips.map((chip) => chipEl(d, chip)))
    .when(x.more > 0, (el) => el.child(div().px(MORE_PX).flex_none().cursor_pointer().text_size(12).text_color(tk.color.fg3).hover((s) => s.text_color(tk.color.fg)).child(say(tk.text, "more", { n: x.more })))), g, CHIP_PY);
}

export function pathTip(chat, tk, rows) {
  const tip = chat.fileTip;
  if (!tip || !rows.some((r) => r.id === tip.row)) return null;
  const c = tk.color, { left, right } = chat.edges(), room = right - left;
  const words = tip.copied ? `${tip.path} · ${tk.text["file.copied"]}` : tip.path;
  const lines = Math.ceil((words.length * CHAR_W) / (room - 2 * TIP_PX)), h = lines * TIP_LINE_H + 2 * TIP_PY;
  const below = tip.bottom + TIP_GAP + h <= (chat.listH || Number.POSITIVE_INFINITY);
  const from = lines > 1 ? left : Math.max(left, Math.min(left + tip.from, right - words.length * CHAR_W - 2 * TIP_PX));
  return div().absolute().left(from).top(below ? tip.bottom + TIP_GAP : Math.max(0, tip.top - TIP_GAP - h)).max_w(room)
    .px(TIP_PX).py(TIP_PY).rounded(tk.size.r).bg(c.panel).border_1().border_color(c.line).text_size(12).line_height(`${TIP_LINE_H}px`).text_color(c.fg2).child(words);
}
