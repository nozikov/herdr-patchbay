import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { withPick, ownOf, answered } from "../questions.js";
import { say } from "../phrases.js";
import { MONO, BTN, tint, rBox } from "./look.js";
import { cutLine, glyph, mono, onPress, spring } from "./blocks.js";
import { led } from "./led.js";
import { permitBusy, permitCode, permitCut, permitOption } from "./permit-form.js";

const PREVIEW_LINES = 6;
const BUTTON_PX = 10;
export const DIMMED = 0.5;

const KINDS = {
  primary: ({ btn, acc, accFg }) => ({ fill: btn ?? acc, ink: accFg, weight: 600 }),
  plain: ({ raise, fg }) => ({ fill: raise, ink: fg, weight: 500 }),
  ghost: ({ fg2 }) => ({ ink: fg2, weight: 500 }),
};

const ONE_LINE = (el) => el.flex_none().h(BTN).whitespace_nowrap();
const IN_LINES = (el) => el.min_h(BTN).max_w_full().min_w(0).py(4).whitespace_normal();

export function button(id, label, { kind, enabled = true, wraps = false, onClick }, tk) {
  const { fill, ink, weight } = KINDS[kind](tk.color);
  const shape = (wraps ? IN_LINES : ONE_LINE)(h_flex().id(id)).px(BUTTON_PX).items_center().rounded(tk.size.r)
    .text_size(12).font_weight(weight).text_color(ink).child(wraps ? div().min_w(0).child(label) : label);
  const look = fill ? shape.bg(fill) : shape;
  return enabled ? look.cursor_pointer().hover((over) => over.opacity(0.85)).on_click(onPress((cx, e) => onClick(e, cx))) : look.opacity(DIMMED);
}

export function waitLine(id, tk, act, filled = true) {
  const line = h_flex().id(id).w_full().h(tk.size.row).px(12).gap(8).items_center().rounded(tk.size.r).cursor_pointer()
    .hover((over) => over.opacity(0.88)).on_click(onPress(act)).child(led(tk.color.wait));
  return filled ? line.bg(tint(tk).wait) : line;
}

const ofThisAgent = (chat, ask) => (ask && ask.addr === chat.addr ? ask : null);

export const byButton = (ask) => Boolean(ask.daemon || ask.permit);
export const openAsk = (chat) => ofThisAgent(chat, chat.dask) ?? ofThisAgent(chat, chat.permit) ?? openLogAsk(chat);

export function openLogAsk({ conv }) {
  const newest = conv?.items.findLast(({ kind }) => kind === "ask");
  return newest && !newest.closed && newest.questions?.length ? newest : null;
}

export function formShown(chat) {
  const ask = chat.status() === "blocked" ? openAsk(chat) : null;
  return ask && chat.ans?.id === ask.id ? ask : null;
}

const put = (list, i, value) => list.map((x, j) => (j === i ? value : x));

const answeredByClick = (ask, st, step) => ask.questions.length === 1 && !st.multi[step] && !byButton(ask);

export function pickOption(chat, ask, i, cx, now = true) {
  if (chat.ansBusy || permitBusy(chat)) return;
  const st = chat.ans, step = st.step;
  chat.ans = withPick(st, step, i);
  if (now && answeredByClick(ask, st, step)) chat.answerAct({ type: "pick", index: i }, cx);
}

export function pickOwn(chat) {
  if (chat.ansBusy) return;
  const st = chat.ans, step = st.step, on = !ownOf(st)[step];
  const picks = st.multi[step] || !on ? st.picks : put(st.picks, step, []);
  chat.ans = { ...st, picks, own: put(ownOf(st), step, on) };
}

function head(chat, tk, ask, said) {
  const { step, folded } = chat.ans, { color: c, text: T } = tk, of = ask.questions.length;
  const flip = () => { chat.ans = { ...chat.ans, folded: !folded }; };
  const place = of > 1 ? [mono(say(T, "stepOf", { n: step + 1, of }), 11.5, c.fg3)] : [];
  return waitLine(folded ? "pb-chat-answer" : "pb-chat-answer-head", tk, flip, folded).tooltip(folded ? T.answer : T.foldForm)
    .children([cutLine(said, 12.5, c.fg).font_weight(500), ...place, glyph(tk, folded ? "chevron-right" : "chevron-down", c.fg3)]);
}

function optionRow(tk, id, { key, label, about = "", on, quiet }, act) {
  const { color: c } = tk;
  const row = h_flex().id(id).w_full().h(tk.size.row).px(8).gap(8).items_center().rounded(tk.size.r).cursor_pointer().on_click(onPress(act))
    .children([mono(key, 11.5, c.fg3).w(tk.size.icon),
      div().min_w(0).truncate().text_size(13).font_weight(on ? 600 : 400).text_color(quiet ? c.fg2 : c.fg).child(label), cutLine(about, 12, c.fg3)]);
  return on ? row.bg(c.panel).child(glyph(tk, "check", c.acc)) : row.hover((over) => over.bg(tint(tk).wait));
}

function under(tk, lines, asCode) {
  const c = tk.color;
  return v_flex().ml(8 + tk.size.icon + 8).mr(8).my(4).px(8).py(4).rounded(tk.size.r).bg(c.panel)
    .text_size(12).text_color(c.fg2).when(asCode, (el) => el.font_family(MONO))
    .children(lines.map((l) => div().w_full().truncate().child(l || " ")));
}

function permitOptions(chat, tk, ask) {
  const picks = chat.ans.picks[0] ?? [];
  return v_flex().w_full().px(4).children(ask.questions[0].options.map((o, i) =>
    permitOption(tk, `pb-chat-answer-${i}`, { label: o.label, on: picks.includes(i) }, (cx) => pickOption(chat, ask, i, cx))));
}

const askBody = (chat, tk, ask) => (ask.permit && !ask.permit.complete ? permitCut(chat, tk, button)
  : v_flex().w_full().child(ask.permit ? permitOptions(chat, tk, ask) : options(chat, tk, ask)).child(actions(chat, tk, ask) ?? div().h(4)));

function options(chat, tk, ask) {
  const st = chat.ans, step = st.step, q = ask.questions[step], T = tk.text;
  const rows = [];
  q.options.forEach((o, i) => {
    const on = st.picks[step]?.includes(i) ?? false;
    rows.push(optionRow(tk, `pb-chat-answer-${i}`, { key: byButton(ask) ? "" : String(i + 1), label: o.label, about: o.about, on }, (cx) => pickOption(chat, ask, i, cx)));
    if (on && o.preview) rows.push(under(tk, String(o.preview).split("\n").slice(0, PREVIEW_LINES), true));
  });
  const own = ownOf(st)[step];
  if (byButton(ask)) return v_flex().w_full().px(4).children(rows);
  rows.push(optionRow(tk, "pb-chat-answer-other", { key: String(q.options.length + 1), label: T.other, on: own, quiet: !own }, () => pickOwn(chat)));
  if (own) rows.push(under(tk, [st.other[step]?.trim() ? st.other[step] : T.otherPlaceholder], false));
  return v_flex().w_full().px(4).children(rows);
}

function actions(chat, tk, ask) {
  const { ans: st } = chat, { step } = st, { text: T } = tk, count = ask.questions.length;
  if (answeredByClick(ask, st, step) && !ownOf(st)[step]) return null;
  const goTo = (to) => () => { if (!chat.ansBusy) chat.ans = { ...chat.ans, step: to }; };
  const back = { kind: "ghost", onClick: goTo(step - 1) }, next = { kind: "plain", enabled: answered(st, step), onClick: goTo(step + 1) };
  const submit = { kind: "primary", enabled: ask.questions.every((_, i) => answered(st, i)), onClick: (_e, cx) => chat.answerAct({ type: "submit" }, cx) };
  return h_flex().w_full().px(8).pt(4).pb(8).gap(4).items_center().children([
    ...(step > 0 ? [button("pb-chat-answer-back", T.back, back, tk)] : []), spring(),
    step < count - 1 ? button("pb-chat-answer-next", T.next, next, tk) : button("pb-chat-answer-submit", T.submit, submit, tk)]);
}

function codeBlock(tk, [command, ...rest]) {
  const c = tk.color;
  return v_flex().id("pb-chat-answer-code").mx(12).mt(4).mb(6).px(10).py(6).rounded(tk.size.r).bg(c.canvas).overflow_hidden()
    .font_family(MONO).text_size(12.5).text_color(c.fg)
    .child(div().w_full().child(command))
    .children(rest.map((l) => div().w_full().text_color(c.fg3).child(l)));
}

const codeOf = (chat, tk, ask, lines) => (ask.permit ? permitCode(chat, tk, ask, lines) : codeBlock(tk, lines));

export function answerNote(chat, tk) {
  const { ansNote: note } = chat, { color: c } = tk;
  if (!note) return null;
  return h_flex().id("pb-chat-ans-note").w_full().pb(8).px(4).gap(8).items_center().cursor_pointer().text_color(c.fg3)
    .hover((over) => over.text_color(c.fg)).on_click(onPress(() => chat.openTerminal()))
    .children([div().flex_1().min_w(0).truncate().text_size(12).child(note.text ?? note), glyph(tk, "terminal")]);
}

const questionWords = (tk, { text, detail }) => div().w_full().px(12).pt(4).pb(detail?.length ? 2 : 8)
  .text_size(13).font_weight(500).text_color(tk.color.fg).child(text);
const detailLines = (tk, { detail }) => (detail?.length ? v_flex().w_full().px(12).pb(8).text_size(12).text_color(tk.color.fg3)
  .children(detail.map((line) => div().w_full().child(line))) : null);

export const questionFormMethods = {
  questionForm(tk) {
    const ask = formShown(this);
    if (!ask) return null;
    const q = ask.questions[this.ans.step] ?? ask.questions[0], asked = [tk.text.asked, q.header].filter(Boolean).join(" · ");
    if (this.ans.folded) return div().w_full().mb(8).child(head(this, tk, ask, q.text));
    const form = v_flex().id("pb-chat-answer").w_full().mb(8).rounded(rBox(tk)).bg(tint(tk).wait)
      .children([head(this, tk, ask, asked), q.code ? codeOf(this, tk, ask, q.code) : questionWords(tk, q), detailLines(tk, q), askBody(this, tk, ask)].filter(Boolean));
    return this.ansBusy || permitBusy(this) ? form.opacity(DIMMED) : form;
  },
};
