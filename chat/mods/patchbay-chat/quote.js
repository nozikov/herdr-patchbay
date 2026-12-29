export function contextPct(used, window) {
  if (!Number.isFinite(used) || !Number.isFinite(window) || used <= 0 || window <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((used / window) * 100)));
}

const QUOTE_MAX = 40;

export function quoteOf(text) {
  const lines = String(text ?? "").split("\n");
  const shown = lines.slice(0, QUOTE_MAX).map((l) => (l === "" ? ">" : `> ${l}`));
  if (lines.length > QUOTE_MAX) shown.push("> …");
  return `${shown.join("\n")}\n\n`;
}

export function swapIn(queue, msg, draft, make) {
  const at = (queue ?? []).findIndex((m) => m.id === msg?.id);
  if (at < 0 || queue[at].sending) return null;
  const files = draft?.files ?? [];
  const keep = String(draft?.text ?? "").trim() || files.length;
  const queueNext = [...queue];
  queueNext.splice(at, 1, ...(keep ? [make(draft.text ?? "", files)] : []));
  return { queue: queueNext, box: { text: queue[at].text, files: queue[at].files } };
}

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|tiff?|heic)$/i;
const IMAGES_MAX = 6;

export function imagePaths(text) {
  const lines = String(text ?? "").split("\n");
  const paths = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    const l = lines[i].trim();
    if (l === "") continue;
    if (!l.startsWith("/")) break;
    paths.unshift(l);
  }
  return paths.filter((p) => IMAGE.test(p)).slice(0, IMAGES_MAX);
}
