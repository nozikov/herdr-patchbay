const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_END = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const HEAD = 512;
const CHUNK = 8192;
const STARTS = [["png", 0, PNG], ["jpg", 0, [0xff, 0xd8, 0xff]], ["gif", 0, [0x47, 0x49, 0x46, 0x38]], ["ico", 0, [0, 0, 1, 0]], ["webp", 8, [0x57, 0x45, 0x42, 0x50]]];
const SVG_START = /^(?:\u00ef\u00bb\u00bf)?\s*(?:<\?xml[^<>]*\?>\s*)?(?:<!--[^<>]*-->\s*)*(?:<!doctype svg[^<>]*>\s*)?<svg[\s>]/i;
const SVG_CONTENT_NOT_TAKEN = [/<!entity/i, /<(?:\w+:)?(?:script|foreignobject|image|iframe|style\s[^>]*src)\b/i, /@import/i, /\bhref\s*=\s*["']?\s*[^"'#\s]/i, /url\(\s*["']?\s*[^"'#\s)]/i];

const holds = (bytes, at, want) => want.every((b, i) => bytes[at + i] === b);

export function asText(bytes, limit = bytes.length) {
  let out = "";
  for (let i = 0; i < Math.min(bytes.length, limit); i += CHUNK) out += String.fromCharCode(...bytes.slice(i, Math.min(i + CHUNK, limit)));
  return out;
}

export function pictureKind(bytes) {
  const known = STARTS.find(([, at, want]) => holds(bytes, at, want))?.[0];
  if (known) return known;
  return SVG_START.test(asText(bytes, HEAD)) ? "svg" : null;
}

export const wholePng = (bytes) => Boolean(bytes) && holds(bytes, 0, PNG) && holds(bytes, bytes.length - PNG_END.length, PNG_END);

export const safeSvg = (text) => !SVG_CONTENT_NOT_TAKEN.some((bad) => bad.test(text));
