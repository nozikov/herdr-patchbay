import { resetSection } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { segmented, select, toggle, settingRow, sectionHeading } from "./controls.js";

const START_TABS = ["last", "worlds", "status"];

export const sidebar = {
  id: "sidebar",
  title: (t) => t("settings.section.sidebar"),

  render(ctx) {
    const { t, tk, config } = ctx;
    const sb = config.sidebar;
    const save = (path) => (v, _e, cx) => ctx.save((raw) => editConfig(raw, ["sidebar", ...path], v), cx);
    return [
      sectionHeading(t("settings.sidebar.start"), tk, { first: true }),
      settingRow(t("settings.sidebar.startTab"), t("settings.sidebar.startTab.sub"),
        select("pb-sb-start", {
          value: sb.startTab, open: ctx.state.list === "start", width: 176,
          options: START_TABS.map((v) => ({ value: v, label: t(`settings.startTab.${v}`) })),
          onToggle: (_e, cx) => { ctx.state.list = ctx.state.list === "start" ? null : "start"; cx.notify(); },
          onPick: (v, e, cx) => { ctx.state.list = null; save(["startTab"])(v, e, cx); cx.notify(); },
        }, tk), tk, "settings.sidebar.startTab"),
      sectionHeading(t("settings.sidebar.queue"), tk),
      settingRow(t("settings.sidebar.previews"), t("settings.sidebar.previews.sub"),
        toggle("pb-sb-previews", sb.hidePreviews, save(["hidePreviews"]), tk), tk, "settings.sidebar.previews"),
      settingRow(t("settings.sidebar.order"), t("settings.sidebar.order.sub"),
        segmented("pb-sb-order", [["oldest", t("settings.sidebar.order.oldest")], ["newest", t("settings.sidebar.order.newest")]],
          sb.queueOrder, save(["queueOrder"]), tk), tk, "settings.sidebar.order"),
      settingRow(t("settings.sidebar.highlight"), t("settings.sidebar.highlight.sub"),
        toggle("pb-sb-highlight", sb.highlightUntilOpened, save(["highlightUntilOpened"]), tk), tk, "settings.sidebar.highlight"),
      sectionHeading(t("settings.sidebar.sessions"), tk),
      settingRow(t("settings.sidebar.grouping"), t("settings.sidebar.grouping.sub"),
        segmented("pb-sb-grouping", ["auto", "always", "never"].map((v) => [v, t(`settings.grouping.${v}`)]), sb.grouping, save(["grouping"]), tk), tk, "settings.sidebar.grouping"),
      settingRow(t("settings.sidebar.expand"), null, toggle("pb-sb-expand", sb.expandOnlyCurrent, save(["expandOnlyCurrent"]), tk), tk, "settings.sidebar.expand"),
    ];
  },

  reset: (raw) => resetSection(raw, "sidebar"),
};
