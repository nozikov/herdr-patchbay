import { t } from "./i18n.js";
import { SECTION_IDS } from "./settings.js";
import { shortcutGroups } from "./shortcuts.js";
import { FIRST_MESSAGE_KEYS } from "./trackers.js";

const ARROW = " › ";
const SUB = ".sub";
const IRREGULAR_SUB = {
  "settings.secrets.env": "settings.secrets.envSub",
  "settings.secrets.value": "settings.secrets.valueSub",
  "settings.secrets.projects": "settings.secrets.projectsSub",
  "settings.secrets.grants": "settings.secrets.grantsSub",
};

const SHORTCUT_IDS = shortcutGroups([]).flatMap((g) => g.rows.map((r) => r.id));

const TABLE = {
  general: ["settings.general.language", "settings.general.theme", "settings.general.light", "settings.general.density", "settings.general.width", "settings.general.access", "settings.general.launch", "settings.sleep.after"],
  sidebar: ["settings.sidebar.startTab", "settings.sidebar.previews", "settings.sidebar.order", "settings.sidebar.highlight", "settings.sidebar.grouping", "settings.sidebar.expand"],
  worlds: ["settings.worlds.name", "settings.worlds.hue", "settings.worlds.picture", "settings.worlds.site", "settings.worlds.collapsed", "settings.worlds.deleteWorld", "settings.worlds.folder", "settings.worlds.type",
    "settings.worlds.repos", "settings.worlds.worktrees", "settings.worlds.base", "settings.worlds.cleanup", "settings.worlds.grouping", "settings.worlds.removeProject", "settings.worlds.id"],
  trackers: ["settings.trackers.jira.name", "settings.trackers.gitlab.name", "settings.trackers.github.name", "settings.trackers.repos", "settings.trackers.fresh", "settings.trackers.refresh",
    ...FIRST_MESSAGE_KEYS.map((k) => `settings.trackers.first.${k}`)],
  secrets: ["settings.secrets.env", "settings.secrets.value", "settings.secrets.projects", "settings.secrets.grants"],
  notifications: ["settings.notif.enabled", "settings.notif.blocked", "settings.notif.done", "settings.notif.keep", "settings.notif.merge", "settings.notif.herdr"],
  chat: ["settings.chat.defaultView", "settings.chat.defaultAgent", "settings.chat.model", "settings.chat.effort", "settings.chat.browsers", "settings.chat.quick"],
  coordinator: [
    "settings.co.agent", "settings.co.model", "settings.co.effort", "settings.co.view",
    "settings.co.autoCleanSlate", "settings.co.autoUpdate", "settings.co.typeInto",
  ],
  starts: ["settings.st.on", "settings.st.limit", "settings.st.agent", "settings.st.perm"],
  shortcuts: [...SHORTCUT_IDS.map((id) => `settings.keys.${id}`), "settings.keys.change.row"],
};

export const SETTING_ROWS = SECTION_IDS.map((section) => [section, TABLE[section]]);

function subOf(lang, key) {
  const subKey = IRREGULAR_SUB[key] ?? `${key}${SUB}`;
  const sub = t(lang, subKey);
  return sub === subKey ? "" : sub;
}

export function settingRows(lang) {
  const prefix = t(lang, "sidebar.settings");
  return SETTING_ROWS.flatMap(([section, keys]) => keys.map((key) => {
    const title = t(lang, key);
    const meta = [prefix, t(lang, `settings.section.${section}`)].join(ARROW);
    return { id: key, kind: "settings", title, sub: subOf(lang, key), meta, where: `${meta}${ARROW}${title}`, section, row: key };
  }));
}
