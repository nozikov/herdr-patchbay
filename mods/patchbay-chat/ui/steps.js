import { div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { summary, kindOf, onlyThought } from "../work-summary.js";
import { SANS, MONO, QUIET_PY, DIFF_H, chevron, icon, tint, diffShown } from "./look.js";
import { moves, pulse } from "./led.js";

const ICON = { read: "eye", edit: "pencil", run: "terminal", search: "search", web: "globe", agent: "send", plan: "list", tool: "play", think: "brain" };
const GAP = 6;
const wordsInset = (tk) => 2 * (tk.size.icon + GAP);

export function quietBox(tk, opens = true) {
  return v_flex().w_full().px(6).py(QUIET_PY).rounded(tk.size.r)
    .when(opens, (el) => el.cursor_pointer().hover((s) => s.bg(tk.color.raise)));
}

function resultLines(tk, out) {
  const c = tk.color;
  return v_flex().ml(2).mb(3).pl(8).border_l(1).border_color(c.line).text_size(11.5).text_color(c.fg3)
    .children(say(tk.text, out.key, out.params).split("\n").map((l) => div().truncate().child(l || " ")));
}

export const resultBlocks = (tk, out) => (out.parts ?? [out]).map((part) => resultLines(tk, part));

export function diffBlock(tk, diff) {
  const c = tk.color, t = tint(tk), d = diffShown(diff);
  const line = (bg, mark) => (l) => div().h(DIFF_H).px(6).bg(bg).truncate().child(`${mark} ${l}`);
  return v_flex().ml(2).mb(3).rounded(tk.size.r).overflow_hidden().text_size(11.5).text_color(c.fg2)
    .children([...d.del.map(line(t.del, "-")), ...d.add.map(line(t.add, "+"))])
    .when(d.more > 0, (el) => el.child(div().h(DIFF_H).px(6).text_color(c.fg3).child(say(tk.text, "more", { n: d.more }))));
}

function head(tk, x, open, opens) {
  const c = tk.color;
  return h_flex().gap(GAP).items_center().font_family(SANS).text_size(12.5).text_color(c.fg3)
    .child(opens ? svg(chevron(open)).size(tk.size.icon).flex_none() : div().size(tk.size.icon).flex_none())
    .child(svg(icon(ICON[kindOf(x.steps)] ?? ICON.tool)).size(tk.size.icon).flex_none())
    .child(div().flex_1().min_w(0).truncate().child(summary(x.steps, tk.text)));
}

function liveBlock(tk, live, key) {
  const c = tk.color, last = live.length - 1, pulses = moves(`live:${key}`, "working");
  return v_flex().pl(wordsInset(tk)).pt(4).pb(2).gap(3).font_family(MONO).text_size(12)
    .children(live.map((l, i) => {
      const line = div().truncate().text_color(i === last ? c.fg : c.fg3).child(say(tk.text, l.key, l.params));
      return pulse(line, i === last && pulses);
    }));
}

function stepLines(chat, tk, s) {
  const out = chat.results.get(s.id);
  const words = s.kind === "think" ? (el) => el.font_family(SANS).text_color(tk.color.fg3) : (el) => el;
  const said = out && !(s.pics && out.key === "tool.none");
  const lines = s.lines.map((l) => words(div().truncate().child(say(tk.text, l.key, l.params)))), blocks = said ? resultBlocks(tk, out) : [];
  if (out?.commands && blocks.length === lines.length) return lines.flatMap((line, i) => [line, blocks[i]]);
  return [...lines, ...(s.diff ? [diffBlock(tk, s.diff)] : []), ...blocks];
}

export function stepsRow({ chat, x, tk, col, g }) {
  const opens = !onlyThought(x.steps);
  const open = opens && chat.opened.has(x.id);
  const live = chat.liveLines(x);
  return col(quietBox(tk, opens)
    .child(head(tk, x, open, opens))
    .when(Boolean(live), (el) => el.child(liveBlock(tk, live, x.id)))
    .when(open, (el) => el.child(v_flex().pl(wordsInset(tk)).pt(4).pb(2).gap(3).font_family(MONO).text_size(12).text_color(tk.color.fg2)
      .children(x.steps.flatMap((s) => stepLines(chat, tk, s))))), g - 6, 0);
}
