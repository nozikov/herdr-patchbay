import { notify, setShared, shared } from "herdr";
import { t } from "../lib/i18n.js";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { REPORTS_UNSEEN } from "./shared.js";
import { DRAFT } from "./box-look.js";

const LOOKS_APART_MS = 60000;

const unseen = () => shared(REPORTS_UNSEEN) ?? {};
const isRecent = (look) => Boolean(look) && Date.now() - look.last < LOOKS_APART_MS;

function titleOf(view, { coordinates, name }) {
  const say = (key, params) => t(view.config.language, key, params);
  const world = view.config.worlds.find((item) => item.id === coordinates);
  return world ? say("report.unseen.coordinator", { world: world.name || world.id }) : say("report.unseen.session", { name });
}

export function noteUnseen(view, target, look) {
  const now = Date.now(), all = unseen(), was = all[target.id];
  const since = isRecent(was) ? was.since : now, isTold = was?.told === true, tells = !isTold && now - since >= REPORT_KEEP_MS;
  setShared(REPORTS_UNSEEN, { ...all, [target.id]: { since, last: now, told: isTold || tells } });
  if (tells) notify({ title: titleOf(view, target), body: t(view.config.language, look === DRAFT ? "report.unseen.draft" : "report.unseen.body"), level: "error" });
}

export function forgetUnseen(isOver) {
  const all = Object.entries(unseen()), left = all.filter(([id]) => !isOver(id));
  if (left.length < all.length) setShared(REPORTS_UNSEEN, Object.fromEntries(left));
}

export const noteSeen = (target) => forgetUnseen((id) => id === target.id);
