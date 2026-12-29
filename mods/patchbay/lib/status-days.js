const DAY_MS = 86400000;
const WEEK_DAYS = 7;
const TODAY = "today";

const startOfDay = (ms) => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

export function dayOf(since, now) {
  const back = Math.round((startOfDay(now) - startOfDay(since)) / DAY_MS);
  if (back <= 0) return TODAY;
  if (back === 1) return "yesterday";
  if (back < WEEK_DAYS) return `d${back}`;
  return "older";
}

const NAMED_DAYS = new Set([TODAY, "yesterday", "older"]);

export function dayWord(tr, day, at) {
  if (NAMED_DAYS.has(day)) return tr(`status.day.${day}`);
  const d = new Date(at);
  return `${d.getDate()} ${tr("chat.months").split(",")[d.getMonth()]}`;
}

const DAY_PREFIX = "day:";
const dayKey = (day) => `${DAY_PREFIX}${day}`;

export const isDayKey = (key) => typeof key === "string" && key.startsWith(DAY_PREFIX);

function splitDays(rows, now, unfolded) {
  const days = [];
  for (const r of rows) {
    const day = dayOf(r.since, now);
    if (days.at(-1)?.day !== day) days.push({ day, key: dayKey(day), rows: [] });
    days.at(-1).rows.push(r);
  }
  return days.map((d) => ({ ...d, open: (d.day === TODAY) !== unfolded.has(d.key) }));
}

export function freeDays(rows, now, unfolded) {
  const days = splitDays(rows, now, unfolded);
  return days.length < 2 ? null : days;
}

export const OWN = "own";

export function daysWithOwn(rows, now, unfolded) {
  const own = rows.filter((r) => r.star);
  if (!own.length) return freeDays(rows, now, unfolded);
  const key = dayKey(OWN);
  return [{ day: OWN, key, rows: own, open: unfolded.has(key) }, ...splitDays(rows.filter((r) => !r.star), now, unfolded)];
}
