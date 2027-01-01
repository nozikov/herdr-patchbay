import { t } from "../lib/i18n.js";
import { updateOf } from "../lib/cli-version.js";
import { mayUpdate } from "../lib/update-rules.js";
import { cliVersions } from "../io.js";

export const VERSIONS_KEPT_MS = 600000;
const MENU_WAIT_MS = 1500;

const pidOf = (view, id) => view.live.find((a) => a.id === id)?.pid;

export function versionsOf(view, id) {
  const known = view.cliVersions?.get(id);
  return known && known.pid === pidOf(view, id) ? known : null;
}

export async function readVersions(view, sessions, timeout) {
  const asked = sessions.map(({ id, agent }) => ({ id, agent, pid: pidOf(view, id) }));
  const found = await cliVersions(asked, timeout);
  const kept = [...(view.cliVersions ?? [])].filter(([id]) => view.live.some((a) => a.id === id));
  const at = Date.now();
  const seen = asked.filter(({ pid }) => found.has(pid)).map(({ id, pid }) => [id, { running: null, installed: null, ...found.get(pid), pid, at }]);
  view.cliVersions = new Map([...kept, ...seen]);
}

const shownUnderChat = (update, language) => ({ ...update, says: t(language, "update.chat.new", update), act: t(language, "update.chat.now") });

export function updatesFor(view, sessions) {
  const leads = sessions.filter((s) => s.coordinates != null && !s.asleep);
  return new Map(leads.map((s) => [s.id, updateOf(versionsOf(view, s.id))]).filter(([, update]) => update)
    .map(([id, update]) => [id, shownUnderChat(update, view.config?.language)]));
}

export function lookBeforeMenu(view, session) {
  if (!mayUpdate(session)) return null;
  const known = versionsOf(view, session.id);
  if (known && Date.now() - known.at < VERSIONS_KEPT_MS) return null;
  return readVersions(view, [session], MENU_WAIT_MS).catch(() => {});
}
