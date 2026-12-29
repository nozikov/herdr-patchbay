const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

export const SLEEP_AFTER = ["never", "h1", "h4", "d1", "d3", "d7"];
export const SLEEP_AFTER_DEFAULT = "h4";
export const SLEEP_AFTER_MS = { h1: HOUR_MS, h4: 4 * HOUR_MS, d1: DAY_MS, d3: 3 * DAY_MS, d7: 7 * DAY_MS };
