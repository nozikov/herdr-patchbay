export const BINDINGS = "patchbay.chat.bindings";
export function bindingFor(bindings, term, boot) {
  const b = bindings?.[term?.address];
  return boot && b?.boot === boot && b.pid === term?.foreground?.pid
    && typeof b.id === "string" && b.id && typeof b.path === "string" && b.path ? b : null;
}

export const PROCESS_START_ARGS = (pid) => ["LC_ALL=C", "TZ=UTC", "ps", "-o", "lstart=", "-p", String(pid)];
export function processStartMs(text) {
  const m = /^\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2}):(\d{2})\s+(\d{4})$/.exec(String(text ?? "").trim());
  if (!m) return NaN;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(m[1]);
  return month < 0 ? NaN : Date.UTC(Number(m[6]), month, Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
}
export function restoreBinding(bindings, term, startedAt) {
  const b = bindings?.[term?.address];
  if (!bindingFor(bindings, term, b?.boot) || !Number.isFinite(startedAt) || startedAt <= 0) return null;
  return (Number.isFinite(b.startedAt) ? b.startedAt === startedAt : startedAt <= b.boot) ? b : null;
}
