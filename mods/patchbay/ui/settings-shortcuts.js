import { div } from "gpui-kit";
import { shortcutGroups } from "../lib/shortcuts.js";
import { settingRow, sectionHeading, sectionNote, button } from "./controls.js";
import { kbd } from "./kit.js";

const SUB = { newNow: "settings.keys.newNow.sub", codeDeclaration: "settings.keys.codeDeclaration.sub", codeUsages: "settings.keys.codeUsages.sub" };

export const shortcuts = {
  id: "shortcuts",
  title: (t) => t("settings.section.shortcuts"),

  render(ctx) {
    const { t, tk } = ctx;
    const groups = shortcutGroups(ctx.keys());
    const row = (r) => settingRow(t(`settings.keys.${r.id}`), SUB[r.id] ? t(SUB[r.id]) : null,
      r.keys ? kbd(r.keys, tk) : div().text_size(12).text_color(tk.color.fg3).child(t("settings.keys.none")), tk, `settings.keys.${r.id}`);
    return [
      sectionHeading(t("settings.keys.group.navigation"), tk, { first: true }),
      sectionNote(t("settings.keys.note"), tk),
      ...groups[0].rows.map(row),
      ...groups.slice(1).flatMap((g) => [sectionHeading(t(`settings.keys.group.${g.id}`), tk),
        ...(g.id === "code" ? [sectionNote(t("settings.keys.code.note"), tk)] : []), ...g.rows.map(row)]),
      sectionHeading(t("settings.keys.change"), tk),
      settingRow(t("settings.keys.change.row"), t("settings.keys.change.sub"),
        button("pb-keys-open", t("settings.keys.open"), { onClick: (_e, cx) => ctx.openFile(ctx.keysFile, cx) }, tk), tk, "settings.keys.change.row"),
    ];
  },
};
