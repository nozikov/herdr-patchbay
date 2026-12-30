import { notify, setShared, shared } from "herdr";
import { t } from "../lib/i18n.js";
import { updateFailed, updateLeftOf } from "../lib/update-left.js";
import { UPDATE_TOLD } from "./shared.js";

export const RETRY_COMMAND = "patchbay.update-retry";

const say = (view, key, params) => t(view.config?.language, key, params);
const listedOf = (view, id) => view.listed().find((s) => s.id === id) ?? null;

export function warn(view, id, reason) {
  if (reason === "gone") return;
  const who = listedOf(view, id)?.coordinates != null ? "coordinator" : "session";
  const busy = reason === "working" ? `update.no.working.${who}` : `update.no.${reason}`;
  notify({ title: say(view, busy), body: say(view, `update.no.${reason}.body`), level: "warning" });
}

function titleOf(view, session, what) {
  const world = view.config.worlds.find((w) => w.id === session.coordinates);
  return world ? say(view, `update.${what}.coordinator`, { world: world.name || world.id }) : say(view, `update.${what}.session`, { name: session.name });
}

export function tellLost(view, id) {
  const session = listedOf(view, id);
  if (!session || !updateFailed(view.store?.records?.[id])) return;
  notify({ title: titleOf(view, session, "failed"), body: say(view, "update.failed.body"), level: "error", action: { name: RETRY_COMMAND } });
}

function tellAsks(view, id) {
  const session = listedOf(view, id);
  if (!session || !updateLeftOf(view.store?.records?.[id])) return;
  notify({ title: titleOf(view, session, "asks"), body: say(view, "update.asks.body"), level: "error" });
}

const TELL = new Map([["lost", tellLost], ["asks", tellAsks]]);

export function tellOnce(view, id, what) {
  const { at } = updateLeftOf(view.store?.records?.[id]) ?? {}, told = shared(UPDATE_TOLD) ?? {};
  if (!TELL.has(what) || !at || (told[id]?.at === at && told[id].what === what)) return;
  setShared(UPDATE_TOLD, { ...told, [id]: { at, what } });
  TELL.get(what)(view, id);
}
