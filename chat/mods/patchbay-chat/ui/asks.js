import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { say } from "../phrases.js";
import { askAge, askState } from "../asks.js";
import { askedState, goesToSession, isHeld, isWorking } from "../talks.js";
import { ownAnswerKey } from "../chat/asks.js";
import { BTN, chevron, rBox, tint } from "./look.js";
import { led } from "./led.js";
import { button } from "./question-form.js";

const ITEM_GAP = 4, ITEM_PX = 10, ACTS_GAP = 6;
const OPEN_PY = 4, FIRST_LINE_BESIDE_BUTTON = 4;
const OWN_MIN_W = 180, WHY_MAX_W = 620;
const LIST_SHARE = 0.4, LIST_MIN_H = 160;

function headNote(T, { asks, folded, fresh, now }) {
  if (!folded) return T.foldForm.toLowerCase();
  if (fresh) return say(T, "asks.new", { name: fresh.session?.name ?? fresh.text });
  return say(T, "asks.oldest", { age: askAge(T, now - asks[0].at) });
}

function head(chat, tk, shown) {
  const c = tk.color, T = tk.text;
  return h_flex().id("pb-asks-head").w_full().h(tk.size.row).flex_none().px(12).gap(8).items_center().rounded(rBox(tk)).cursor_pointer().hover((s) => s.opacity(0.88))
    .on_click((_e, cx) => { cx.stop_propagation(); chat.foldAsks(!shown.folded); cx.notify(); })
    .child(led(c.wait))
    .child(div().flex_none().text_size(13).font_weight(600).text_color(c.fg).child(say(T, "asks.title", { n: shown.asks.length })))
    .child(div().flex_1().min_w(0).text_right().truncate().text_size(12).text_color(c.fg3).child(headNote(T, shown)))
    .child(svg(chevron(!shown.folded)).size(tk.size.icon).flex_none().text_color(c.fg3));
}

function under(tk, ask, { state, now, talk, open }) {
  const c = tk.color, T = tk.text;
  if (state) return div().w_full().truncate().text_size(12).text_color(state.failed ? c.wait : c.fg3).child(state.words);
  return div().w_full().when(!open, (el) => el.truncate()).text_size(12).text_color(c.fg3).child([ask.session?.name, askAge(T, now - ask.at), askedState(T, talk)].filter(Boolean).join(" · "));
}

function askLine(chat, tk, ask, { shown, state, talk }) {
  const c = tk.color;
  const open = shown.opened === ask.id;
  return h_flex().id(`pb-ask-${ask.id}`).w_full().px(ITEM_PX).gap(ITEM_PX).cursor_pointer().rounded(tk.size.r).hover((s) => s.opacity(0.88))
    .when(!open, (el) => el.h(tk.size.row2).items_center())
    .when(open, (el) => el.min_h(tk.size.row2).py(OPEN_PY).items_start())
    .on_click((_e, cx) => { cx.stop_propagation(); chat.chooseAsk(ask.id, shown.opened); cx.notify(); })
    .child(v_flex().flex_1().min_w(0).when(open, (el) => el.pt(FIRST_LINE_BESIDE_BUTTON))
      .child(div().w_full().when(!open, (el) => el.truncate()).text_size(13).font_weight(600).text_color(c.fg).child(ask.text))
      .child(under(tk, ask, { state, now: shown.now, talk, open })))
    .when(!open && !ask.answer, (el) => el.child(button(`pb-ask-reply-${ask.id}`, tk.text["asks.reply"], { kind: "plain", onClick: () => chat.chooseAsk(ask.id, shown.opened) }, tk)))
    .when(Boolean(ask.session) && ask.session.address !== chat.addr, (el) => el.child(button(`pb-ask-open-${ask.id}`, tk.text["asks.open"], { kind: "ghost", onClick: () => chat.openAskedSession(ask) }, tk)));
}

const actsRow = (children) => h_flex().w_full().flex_wrap().gap(ACTS_GAP).items_center().children(children);

const ownField = (tk, ask, input) => h_flex().flex_1().min_w(OWN_MIN_W).h(BTN).px(ITEM_PX).items_center().rounded(tk.size.r).bg(tk.color.raise)
  .child(input ? Input.new(input).flex_1().min_w(0).text_size(12).text_color(tk.color.fg)
    : div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg3).child(tk.text[ownAnswerKey(ask)]));

function answers(chat, tk, ask, shown) {
  const T = tk.text;
  return actsRow([
    ...ask.options.map((o, i) => button(`pb-ask-${ask.id}-${i}`, o, { kind: i ? "plain" : "primary", onClick: (_e, cx) => chat.answerOwner(ask.id, o, cx) }, tk)),
    ownField(tk, ask, shown.input),
    button(`pb-ask-drop-${ask.id}`, T.remove, { kind: "ghost", onClick: (_e, cx) => chat.tellVerdict("dismiss", ask.id, "", cx) }, tk),
  ]);
}

function resend(chat, tk, ask, state) {
  const T = tk.text;
  const back = button(`pb-ask-back-${ask.id}`, T["asks.back"], { kind: "ghost", onClick: (_e, cx) => chat.tellVerdict("back", ask.id, "", cx) }, tk);
  if (!state.failed && !state.held) return actsRow([back]);
  return actsRow([button(`pb-ask-again-${ask.id}`, T.sendNow, { kind: "primary", onClick: (_e, cx) => chat.answerOwner(ask.id, state.text, cx) }, tk), back]);
}

const saidLine = (tk, state) => div().w_full().text_size(13).text_color(tk.color.fg).child(say(tk.text, "asks.yours", { text: state.text }));

function details(chat, tk, ask, shown, state) {
  return v_flex().w_full().px(ITEM_PX).pb(ITEM_PX).gap(8)
    .when(Boolean(ask.why), (el) => el.child(div().max_w(WHY_MAX_W).text_size(13).text_color(tk.color.fg2).child(ask.why)))
    .when(Boolean((state?.failed || state?.held) && state.text), (el) => el.child(saidLine(tk, state)))
    .child(ask.answer && state ? resend(chat, tk, ask, state) : answers(chat, tk, ask, shown));
}

function item(chat, tk, ask, shown) {
  const talk = chat.talkAsked(ask), itsTurn = goesToSession(ask) ? Boolean(talk && isWorking(talk)) : chat.busy() === "working";
  const state = askState(tk.text, ask, shown.posted(ask), { busy: itsTurn, asleep: talk?.asleep, held: isHeld(talk, ask) });
  return v_flex().flex_none().mx(ITEM_GAP).mb(ITEM_GAP).rounded(tk.size.r).bg(tk.color.panel)
    .child(askLine(chat, tk, ask, { shown, state, talk }))
    .when(shown.opened === ask.id, (el) => el.child(details(chat, tk, ask, shown, state)));
}

const listRoom = (chat) => Math.max(LIST_MIN_H, Math.round((chat.height ?? 0) * LIST_SHARE));

export function asksStrip(chat, tk, cx) {
  const shown = chat.asksShown(cx);
  if (!shown) return null;
  return v_flex().id("pb-asks").flex_none().w_full().mb(8).rounded(rBox(tk)).bg(tint(tk).wait)
    .child(head(chat, tk, shown))
    .when(!shown.folded, (el) => el.child(v_flex().id("pb-asks-list").w_full().max_h(listRoom(chat)).overflow_y_scrollbar()
      .children(shown.asks.map((ask) => item(chat, tk, ask, shown)))));
}
