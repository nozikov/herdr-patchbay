import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { say } from "../phrases.js";
import { THUMB, THUMB_GAP, icon, rBox } from "./look.js";
import { PICTURE_GAP, PAGE_BAR_H, NOTE_H, TILE_X, TILE_X_AT, QUEUED_MAX, QUEUED_THUMB, QUEUED_R, fitted, layPictures, layPage, pictureRoom, stepsInset } from "./picture-look.js";

const moreWords = (tk, n) => div().px(4).flex_none().text_size(12).text_color(tk.color.fg3).child(say(tk.text, "more", { n }));
function smallPicture(pic, side, r) {
  const { w, h } = fitted(pic, side, side);
  return h_flex().size_full().items_center().justify_center().child(image(pic.path).w(w).h(h).flex_none().rounded(r));
}
const frame = (tk, at) => div().w(at.w).h(at.h).flex_none().rounded(tk.size.r).overflow_hidden().bg(tk.color.raise).cursor_pointer();

export function picturesRow({ chat, x, tk, col, g }) {
  const laid = layPictures(x.pics, pictureRoom(chat));
  return col(h_flex().w_full().items_start().gap(PICTURE_GAP).when(x.side === "user", (el) => el.justify_end())
    .when(x.more > 0, (el) => el.items_center().child(moreWords(tk, x.more)))
    .children(x.pics.map((p, i) => frame(tk, laid[i]).child(image(p.path).w(laid[i].w).h(laid[i].h).rounded(tk.size.r)))), g, 4);
}

export function pictureNoteRow({ x, tk, col, g }) {
  const c = tk.color;
  return col(h_flex().w_full().h(NOTE_H).gap(6).items_center().text_size(12).text_color(c.fg3)
    .child(svg(icon(x.icon ?? "image")).size(tk.size.icon).flex_none())
    .child(div().flex_1().min_w(0).truncate().child(say(tk.text, x.note, { name: x.name }))), g, 2);
}

export function pageRow({ chat, x, tk, col, g }) {
  const c = tk.color, at = layPage(x.shot, pictureRoom(chat));
  return col(v_flex().w(at.w).rounded(rBox(tk)).overflow_hidden().bg(c.raise).cursor_pointer()
    .when(Boolean(x.shot), (el) => el.child(div().w(at.w).h(at.shotH).flex_none().child(image(x.shot).w(at.w).h(at.shotH).rounded_t(rBox(tk)))))
    .child(h_flex().h(PAGE_BAR_H).flex_none().px(12).gap(8).items_center()
      .child(svg(icon("globe")).size(tk.size.icon).flex_none().text_color(c.fg3))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(c.fg).child(x.name))
      .child(div().flex_none().text_size(12).text_color(c.fg2).child(tk.text["page.open"]))), g, 4);
}

export function stepPicturesRow({ x, tk, col, g }) {
  const c = tk.color, r = tk.size.r;
  return col(h_flex().w_full().pl(stepsInset(tk)).gap(THUMB_GAP).items_center()
    .children(x.pics.map((p) => div().size(THUMB).flex_none().rounded(r).overflow_hidden().bg(c.raise).cursor_pointer().child(smallPicture(p, THUMB, r))))
    .when(x.more > 0, (el) => el.child(moreWords(tk, x.more))), g, 2);
}

export function fileTile(chat, tk, f, i, remove) {
  const c = tk.color, pic = chat.fileThumb(f.path);
  return div().id(`pb-file-${i}`).relative().size(THUMB).flex_none().rounded(tk.size.r).overflow_hidden().bg(c.raise).tooltip(f.name)
    .when(Boolean(pic), (el) => el.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); chat.openFileLarge(f.path, cx); }).child(smallPicture(pic, THUMB, tk.size.r)))
    .when(!pic, (el) => el.child(h_flex().size_full().items_center().justify_center().child(svg(icon("image")).size(tk.size.icon).text_color(c.fg3))))
    .child(div().id(`pb-file-x-${i}`).absolute().top(TILE_X_AT).right(TILE_X_AT).size(TILE_X).flex().items_center().justify_center().rounded(tk.size.r).cursor_pointer()
      .bg(c.panel).text_color(c.fg2).hover((s) => s.text_color(c.fg)).tooltip(tk.text.remove).on_click(remove).child(svg(icon("x")).size(tk.size.icon)));
}

export const queuedPictures = (chat, tk, files) => files.filter((f) => f.image).slice(0, QUEUED_MAX).flatMap((f) => {
  const pic = chat.fileThumb(f.path);
  return pic ? [div().size(QUEUED_THUMB).flex_none().rounded(QUEUED_R).overflow_hidden().child(smallPicture(pic, QUEUED_THUMB, QUEUED_R))] : [];
});
