const WARN = 70;
const HOT = 90;
const PACE_MARGIN_POINTS = 10;

export function timeLeft(sec) {
  const s = Math.max(0, Math.floor(sec));
  if (s < 60) return "<1m";
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

export function tokens(n) {
  if (n < 1000) return String(n);
  if (n < 999500) return `${Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
}

export function level(percent) {
  if (percent >= HOT) return "hot";
  if (percent >= WARN) return "warn";
  return "ok";
}

function verdict(percent, clock) {
  if (percent > clock + PACE_MARGIN_POINTS) return "ahead";
  if (percent < clock - PACE_MARGIN_POINTS) return "under";
  return "on pace";
}

export function pace(w, now) {
  if (w.resetsAt == null || !w.durationSec) return null;
  const elapsed = Math.min(1, Math.max(0, 1 - (w.resetsAt - now) / w.durationSec));
  return { elapsed, verdict: verdict(w.percent, elapsed * 100) };
}

const RUN_OUT_AFTER_SHARE = 0.2;
const RUN_OUT_HOT_S = 3600;

function runsOutAt(w, observedAt) {
  if (w.resetsAt == null || !w.durationSec || w.percent <= 0 || w.percent >= 100) return null;
  const elapsed = w.durationSec - (w.resetsAt - observedAt);
  if (elapsed < w.durationSec * RUN_OUT_AFTER_SHARE) return null;
  const at = observedAt + ((100 - w.percent) * elapsed) / w.percent;
  return at < w.resetsAt ? at : null;
}

export function runOut(w, observedAt, now) {
  const at = observedAt == null ? null : runsOutAt(w, observedAt);
  if (at == null || at <= now) return null;
  const text = timeLeft(at - now);
  return { text, brief: text.split(" ")[0], level: at - now < RUN_OUT_HOT_S ? "hot" : "warn" };
}

export function ago(epoch, now) {
  const s = Math.max(0, now - epoch);
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
