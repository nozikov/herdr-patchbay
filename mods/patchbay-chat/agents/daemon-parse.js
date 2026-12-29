const RAN_LINE = "{\"stage\":\"go\"}";

const resultLine = (l) => { try { const o = JSON.parse(l); return o && typeof o === "object" && !Array.isArray(o) && typeof o.ok === "boolean" ? o : null; } catch { return null; } };

export function parseDaemon(stdout, code, request) {
  const lines = String(stdout ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const go = lines.indexOf(RAN_LINE);
  if (go < 0) return { ok: false, why: "norun", sent: false };
  const o = code === 0 ? lines.slice(go + 1).map(resultLine).filter(Boolean).at(-1) : null;
  if (!o) return { ok: false, why: "output", sent: null };
  const sent = typeof o.sent === "boolean" ? o.sent : null;
  if (!o.ok) return { ok: false, why: typeof o.why === "string" ? o.why.slice(0, 40) : "?", sent };
  return { ok: true, open: o.open === true, pending: request(o.pending), sent };
}

export function turnAction(p, wordsMax) {
  const words = Buffer.from(String(p.text ?? ""), "utf8").toString("base64");
  return words && words.length <= wordsMax ? ["turn", p.thread, words] : null;
}

export const baseActions = (wordsMax) => Object.freeze({
  status: (p) => ["status", p.thread],
  turn: (p) => turnAction(p, wordsMax),
});