import { svg } from "gpui-kit";

export const ICONS = "mods/patchbay-notices/icons";

export const icon = (name, color, tk) => svg(`${ICONS}/${name}.svg`).size(tk.size.icon).flex_none().text_color(color);
