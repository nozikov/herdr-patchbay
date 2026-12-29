import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { say } from "../phrases.js";
import { quietPictures } from "../pictures.js";
import { modelName } from "../agent.js";
import { MONO, QUIET_PY } from "./look.js";
import { quietBox, resultBlocks, stepsRow } from "./steps.js";
import { cutLine, glyph, words } from "./blocks.js";

const BOX_SIDES = 6, UNDER_THE_HEAD = 18;

const arrow = (tk, open, color) => glyph(tk, open ? "chevron-down" : "chevron-right", color);
const firstLine = (text) => String(text ?? "").split("\n").find((line) => line.trim()) ?? "";
const headOf = (tk, open, parts) => h_flex().gap(6).items_center().children([arrow(tk, open, tk.color.fg3), ...parts]);
const folding = ({ tk, col, g }, parts) => col(quietBox(tk).children(parts.filter(Boolean)), g - BOX_SIDES, 0);

export function briefRow(d) {
  const { chat, x, tk, pre } = d, { color: c } = tk, open = chat.opened.has(x.id);
  const whole = () => div().pl(UNDER_THE_HEAD).pt(6).text_size(12.5).text_color(c.fg2)
    .child(TextView.markdown(`${pre}chat-brief-${x.id}`, quietPictures(x.text) || " ").selectable(true));
  return folding(d, [headOf(tk, open, [words(x.label, 12, c.fg2), ...(open ? [] : [cutLine(firstLine(x.text), 12, c.fg3)])]), open && whole()]);
}

export function cardRow(d) {
  const { chat, x, tk } = d, { color: c } = tk, open = chat.opened.has(x.id);
  const [{ id, model, lines: [did] }] = x.steps, out = open ? chat.results.get(id) : null;
  const by = model ? [words(modelName(model), 11, c.fg3)] : [];
  return folding(d, [
    headOf(tk, open, [cutLine(say(tk.text, did.key, did.params), 12, c.fg3), ...by]).font_family(MONO),
    out && v_flex().pl(UNDER_THE_HEAD).pt(4).pb(2).font_family(MONO).text_size(12).text_color(c.fg2).children(resultBlocks(tk, out))]);
}

export function workedRow({ x, tk, col, g }) {
  const { color: c } = tk;
  const line = h_flex().gap(4).items_center().cursor_pointer().text_size(12.5).text_color(c.fg2).hover((over) => over.text_color(c.fg));
  return col(h_flex().w_full().child(line.child(x.text).child(arrow(tk, x.open))), g, QUIET_PY);
}

export const toolsRow = (d) => (d.x.card ? cardRow(d) : stepsRow(d));
