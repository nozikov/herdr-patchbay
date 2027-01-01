import { notify, setShared, shared } from "herdr";
import { t } from "../lib/i18n.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { REPORTS_UNSEEN } from "./shared.js";

const LOOKS_APART_MS = 60000;
const FORGOTTEN_MS = 86400000;

const unseen = () => shared(REPORTS_UNSEEN) ?? {};
const isRecent = (look) => Boolean(look) && Date.now() - look.last < LOOKS_APART_MS;

export const isUnseen = ({ id }) => isRecent(unseen()[id]);

function titleOf(view, { coordinates, name }) {
  const say = (key, params) => t(view.config.language, key, params);
  const world = view.config.worlds.find((item) => item.id === coordinates);
  return world ? say("report.unseen.coordinator", { world: world.name || world.id }) : say("report.unseen.session", { name });
}

const lately = (all, now) => Object.fromEntries(Object.entries(all).filter(([, look]) => now - look.last < FORGOTTEN_MS));

export function noteUnseen(view, target) {
  const now = Date.now(), all = unseen(), was = all[target.id];
  const since = isRecent(was) ? was.since : now, isTold = was?.told === true, tells = !isTold && now - since >= REPORT_KEEP_MS;
  setShared(REPORTS_UNSEEN, { ...lately(all, now), [target.id]: { since, last: now, told: isTold || tells } });
  if (tells) notify({ title: titleOf(view, target), body: t(view.config.language, "report.unseen.body"), level: "error" });
}

export function noteSeen({ id }) {
  const { [id]: was, ...others } = unseen();
  if (was) setShared(REPORTS_UNSEEN, others);
}
