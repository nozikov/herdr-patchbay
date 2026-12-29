import { notify, shared, setShared } from "herdr";
import { t } from "../lib/i18n.js";
import { withAsks } from "../lib/owner-asks-count.js";
import { CHAT_AGENTS } from "../lib/view.js";
import { CHAT_PREFS, OWNER_ASKS, VIEW_ACT } from "./shared.js";

function askedAbout(sessions, { id, address, sessionName }) {
  const named = sessions.filter((s) => s.name === sessionName);
  return sessions.find((s) => s.id === id) ?? sessions.find((s) => address && s.address === address) ?? (named.length === 1 ? named[0] : null);
}

const sayGone = (lang, name) => notify({ title: t(lang, "asks.gone"), body: t(lang, "asks.goneWhere", { name }), level: "info" });

export const asksOpenMethods = {
  openAsks(worldId, cx) {
    setShared(CHAT_PREFS, { ...shared(CHAT_PREFS), asksFolded: false });
    const lead = withAsks(this.listed(), shared(OWNER_ASKS)?.worlds).find((s) => s.asks && s.coordinates === worldId);
    if (lead && CHAT_AGENTS.includes(lead.agent)) setShared(VIEW_ACT, { id: lead.id, addr: lead.address ?? null, view: "chat", at: Date.now() });
    this.coordinator(worldId, cx);
  },

  openAsked(asked, cx) {
    const s = askedAbout(this.listed(), asked);
    if (s) this.open(s, cx);
    else sayGone(this.config?.language, asked.sessionName ?? "");
  },
};
