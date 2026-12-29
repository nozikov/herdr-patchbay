import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";

const MONO = "JetBrains Mono";

export function groupHead(title, opts, tk) {
  const { count, countColor, meta, metaColor, dim = false } = opts ?? {};
  const c = tk.color;
  return h_flex().items_center().gap(6).min_w(0)
    .child(div().text_size(14).font_weight(600).text_color(dim ? c.fg3 : c.fg).truncate().child(title))
    .when(count != null, (s) => s.child(div().font_family(MONO).text_size(11).font_weight(600).text_color(countColor ?? c.fg3).child(String(count))))
    .when(meta != null, (s) => s.child(div().flex_1().min_w(0).flex().justify_end().text_size(11).text_color(metaColor ?? c.fg3).truncate().child(meta)));
}

const PIC_R = 4;
const SMALL_PIC = 12;
const SMALL_PIC_R = 3;

export const smallPic = (pic) => image(pic).size(SMALL_PIC).flex_none().rounded(SMALL_PIC_R);

export function worldMark(hue, tk, pic = null, size = tk.size.icon) {
  if (pic) return image(pic).size(size).flex_none().rounded(PIC_R);
  return div().size(tk.size.led ?? 8).flex_none().rounded(2).bg(hue == null ? tk.color.fg3 : tk.channel(hue));
}

const BLOCK_MX = 6;

function roundedAt(row, i, n, radius) {
  const top = i === 0 ? row.rounded_t(radius) : row;
  return i === n - 1 ? top.rounded_b(radius) : top;
}

export function listBlock(rows, { fill, lineFrom }, tk) {
  const inner = [];
  rows.forEach((r, i) => {
    if (inner.length) inner.push(div().h(1).flex_none().ml(lineFrom).bg(tk.color.line));
    inner.push(roundedAt(r, i, rows.length, tk.size.rBox));
  });
  return v_flex().flex_none().mx(BLOCK_MX).mb(6).rounded(tk.size.rBox).overflow_hidden().bg(fill ?? tk.color.block ?? tk.color.panel).children(inner);
}
