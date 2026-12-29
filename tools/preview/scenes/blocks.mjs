import { v_flex, h_flex, div, InputState } from "../dom-stub.mjs";
import { imp, both, text } from "./kit.mjs";

const TX = text("blocks");
const { signal, glyphOf, tile } = await imp("ui/signal.js");
const { viewTabs, groupHead, worldMark, listBlock } = await imp("ui/kit.js");
const { segmented, toggle, select, textInput, staticField, button } = await imp("ui/controls.js");
const { HUES } = await imp("lib/config.js");
const BLOCK = { width: 520, estimate: 96 };
const OPEN_LIST_ROOM = 40;
const pad = (tk, ...kids) => v_flex().p(16).gap(12).bg(tk.color.panel).text_color(tk.color.fg).font_family("Inter").text_size(13).children(kids);
const line = (...kids) => h_flex().gap(12).items_center().flex_wrap().children(kids);
const cap = (tk, said) => div().text_size(12).text_color(tk.color.fg3).child(said);
const none = () => null;
const ROW_PAD = 8;
const ROW_GAP = 8;
const plainRow = (name, state, tk) => h_flex().h(tk.size.row2).flex_none().px(ROW_PAD).gap(ROW_GAP).items_center()
  .child(signal(state, tk)).child(div().text_size(13).font_weight(500).child(name));
const rowsOf = (names, state, tk) => names.map((n) => plainRow(n, state, tk));
const lineAt = (tk) => ROW_PAD + tk.size.icon + ROW_GAP;
const CLAUDE = glyphOf({ key: "claude", icon: "icons/claude.svg" });
const signalLine = (tk, glyph) => line(...TX.signals.map(([st, label]) => h_flex().gap(8).items_center().child(signal(st, tk, glyph)).child(div().child(label))));
both("block-signal", { ...BLOCK, estimate: 150 }, (tk) => ({ build: () => pad(tk,
  cap(tk, TX.signalGlyph), signalLine(tk, CLAUDE), cap(tk, TX.signalDot), signalLine(tk, null)) }));
const tileLine = (tk) => line(...TX.signals.map(([st, label]) => h_flex().gap(8).items_center().child(tile(st, tk, CLAUDE)).child(div().child(label))));
both("block-tile", { ...BLOCK, estimate: 110 }, (tk) => ({ build: () => pad(tk, cap(tk, TX.tileCap), tileLine(tk)) }));
both("block-button", BLOCK, (tk) => ({ build: () => pad(tk, line(
  button("b1", TX.create, { primary: true, onClick: none }, tk), button("b2", TX.cancel, { onClick: none }, tk),
  button("b3", TX.start, { ghost: true, onClick: none }, tk), button("b4", TX.create, { primary: true, enabled: false }, tk))) }));
both("block-segmented", BLOCK, (tk) => ({ build: () => pad(tk,
  segmented("seg", [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["max", "Max"]], "medium", none, tk)) }));
both("block-viewtabs", BLOCK, (tk) => ({ build: () => pad(tk,
  viewTabs("vt", [{ id: "worlds", label: TX.worlds }, { id: "status", label: TX.status, count: 3, countColor: tk.color.wait }], "worlds", none, tk),
  viewTabs("vt2", [{ id: "terminal", label: TX.terminal }, { id: "chat", label: TX.chat }], "chat", none, tk),
  viewTabs("vt3", TX.epics.map(([id, label, count], i) => ({ id, label, count, ...(i ? { onClose: none, over: i === 1 } : {}) })), "board", none, tk)) }));
const epicTabs = (id, tk, second = {}) => viewTabs(id, TX.epics.map(([key, label, count], i) => ({ id: key, label, count,
  ...(i ? { onClose: none, over: false } : {}), ...(i === 1 ? second : {}) })), "reg", none, tk);
both("block-viewtabs_rename", { width: 520, estimate: 220 }, (tk) => ({ note: TX.rename.note, build: () => pad(tk,
  cap(tk, TX.rename.before), epicTabs("rn1", tk),
  cap(tk, TX.rename.editing), epicTabs("rn2", tk, { edit: InputState.new({ value: TX.epics[1][1] }) }),
  cap(tk, TX.rename.after), epicTabs("rn3", tk, { label: TX.rename.own })) }));
both("block-grouphead", { ...BLOCK, estimate: 130 }, (tk) => ({ build: () => pad(tk,
  groupHead(TX.waiting, { count: 3, countColor: tk.color.wait }, tk), groupHead(TX.working, { count: 4, countColor: tk.color.run }, tk),
  groupHead(TX.free, { count: 4, meta: TX.more, dim: true }, tk)) }));
both("block-worldmark", BLOCK, (tk) => ({ build: () => pad(tk, line(...HUES.map((h) => worldMark(h, tk)), worldMark(null, tk)),
  cap(tk, TX.hues)) }));
both("block-field", BLOCK, (tk) => ({ build: () => pad(tk, line(
  textInput("f1", InputState.new({ value: "288" }), { width: 96 }, tk),
  textInput("f2", InputState.new({ value: "herdr-patchbay" }), { focused: true }, tk),
  staticField("f3", "github.com", { mono: true }, tk))) }));
both("block-select", { width: 520, estimate: 170 }, (tk) => ({ build: () => pad(tk, line(
  select("s1", { value: "ru", options: [{ value: "ru", label: TX.russian }, { value: "en", label: "English" }], open: false, onToggle: none, onPick: none }, tk),
  toggle("t1", true, none, tk), toggle("t2", false, none, tk)),
select("s2", { value: "sh", options: [{ value: "sh", label: "Ashdown", hue: 305 }, { value: "fw", label: "Eastley", hue: 250 }],
  open: true, onToggle: none, onPick: none, width: 200 }, tk), div().h(OPEN_LIST_ROOM)) }));
both("block-listblock", { width: 520, estimate: 330 }, (tk) => ({ build: () => pad(tk,
  listBlock(rowsOf(TX.rows, "working", tk), { fill: null, lineFrom: lineAt(tk) }, tk),
  listBlock(rowsOf(TX.waitRows, "waiting", tk), { fill: tk.tint.wait, lineFrom: lineAt(tk) }, tk)).bg(tk.color.side) }));
