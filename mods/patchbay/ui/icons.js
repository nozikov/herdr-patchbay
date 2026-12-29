import { svg } from "gpui-kit";

const DIR = "mods/patchbay/icons";

export function icon(name, color, tk) {
  return svg(`${DIR}/${name}.svg`).size(tk.size.icon).flex_none().text_color(color);
}
