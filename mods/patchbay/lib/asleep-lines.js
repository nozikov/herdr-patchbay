import { ageWords, oneLine } from "./state-lines.js";

const SHOWN_AT_MOST = 5;
const SAID_MAX = 120;
const ASLEEP_LABEL = 'Asleep (their program is closed, their conversation is kept; patchbay-wake <name or id> "<message>" wakes one and gives it the message)';
const newestFirst = (a, b) => (b.sleptAt ?? b.since ?? 0) - (a.sleptAt ?? a.since ?? 0);

function held(card) {
  if (card.parked) return "blocked by the owner";
  return card.star ? "led by the owner" : null;
}

export function restedWords(card) {
  const facts = [`id ${card.id}`, card.branch && `branch ${card.branch}`, card.dir && `folder ${card.dir}`, held(card)].filter(Boolean).join(", ");
  const said = oneLine(card.said, SAID_MAX);
  return said ? `${facts}: ${said}` : facts;
}

function sleptFor({ sleptAt }, now) {
  if (!sleptAt) return "";
  const age = ageWords(sleptAt, now);
  return age === "now" ? " since just now" : ` for ${age}`;
}

function asleepLine(card, now) {
  return `    "${oneLine(card.name, 60) ?? ""}" asleep${sleptFor(card, now)}, ${restedWords(card)}`;
}

export function asleepLines(cards, { now, cut }) {
  const shown = cut ? [...cards].sort(newestFirst).slice(0, SHOWN_AT_MOST) : cards;
  const more = cards.length > shown.length ? [`    ${cards.length - shown.length} more: patchbay-state --project <id> lists them`] : [];
  return [`  ${ASLEEP_LABEL} ${cards.length}:`, ...shown.map((card) => asleepLine(card, now)), ...more];
}
