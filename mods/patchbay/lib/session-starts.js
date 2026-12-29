import { ACCESS, ASK } from "./access.js";
import { OWN, PROGRAM_KEY, WORD, matching, clampLimit } from "./coordinator-settings.js";

export const SESSION_STARTS_DEFAULTS = Object.freeze({ on: true, limit: 4, agent: OWN, perm: ASK });

const objectOf = (raw) => (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {});

export function parseSessionStarts(raw, legacy, access) {
  const starts = objectOf(raw), co = objectOf(legacy), d = SESSION_STARTS_DEFAULTS;
  const value = (key, oldKey) => (Object.hasOwn(starts, key) ? starts[key] : co[oldKey]);
  const on = value("on", "start"), limit = value("limit", "limit");
  return {
    on: typeof on === "boolean" ? on : d.on,
    limit: typeof limit === "number" ? clampLimit(limit) ?? d.limit : d.limit,
    agent: matching(value("agent", "sessionAgent"), PROGRAM_KEY, d.agent),
    perm: matching(value("perm", "sessionPerm"), WORD, ACCESS.includes(access) ? access : d.perm),
  };
}
