const DAY_MS = 86400000, WEEK = 7, YEAR = 12;

export const dayOf = (at) => new Date(at).setHours(0, 0, 0, 0);

function namesIn(text, count) {
  const names = String(text ?? "").split(",").map((name) => name.trim());
  return names.length === count ? names : [];
}

function dateWords(date, now, text) {
  const weekday = namesIn(text.daysShort, WEEK)[date.getDay()];
  const month = namesIn(text.months, YEAR)[date.getMonth()] ?? date.getMonth() + 1;
  const year = date.getFullYear() === now.getFullYear() ? null : date.getFullYear();
  return [weekday, date.getDate(), month, year].filter(Boolean).join(" ");
}

export function dayLabel(at, now, text) {
  const date = new Date(at), daysAgo = Math.round((dayOf(now) - dayOf(at)) / DAY_MS);
  if (daysAgo === 0) return text.today;
  if (daysAgo === 1) return text.yesterday;
  const thisWeek = daysAgo > 1 && daysAgo < WEEK;
  return (thisWeek ? namesIn(text.days, WEEK)[date.getDay()] : null) ?? dateWords(date, now, text);
}
