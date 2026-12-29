import { webUrl, sameSite } from "./site-address.js";

export const STORED_PX = 128;
export const VECTOR_PX = 1024;
const MOST_TRIED = 6;
const MOST_LINKS = 50;
const APPLE_PX = 180;
const UNKNOWN_PX = 48;
const TOUCH = 0, LINKED = 1, INSTALLED = 2, MASKED = 3;
const LINK_TAG = /<link\b([^<>]{1,2000})>/gi;
const BASE_TAG = /<base\b([^<>]{1,2000})>/i;
const ATTRIBUTE = /([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/gi;

const plain = (text) => text.replace(/&amp;/gi, "&").trim();

function attributes(tag) {
  const out = {};
  for (const [, name, quoted, single, bare] of tag.matchAll(ATTRIBUTE)) out[name.toLowerCase()] ??= plain(quoted ?? single ?? bare ?? "");
  return out;
}

function largest(sizes, unknown) {
  const text = String(sizes ?? "").toLowerCase();
  if (text.split(/\s+/).includes("any")) return VECTOR_PX;
  const sides = [...text.matchAll(/(\d{1,5})x(\d{1,5})/g)].map((m) => Math.min(Number(m[1]), Number(m[2])));
  return sides.length ? Math.max(...sides) : unknown;
}

const isVector = (type, href) => String(type ?? "").includes("svg") || /\.svg(?:[?#]|$)/i.test(href);
const guessed = (type, href) => (isVector(type, href) ? VECTOR_PX : UNKNOWN_PX);

function iconOf(link, rel) {
  const dark = /dark/i.test(link.media ?? "");
  if (rel.some((r) => r.startsWith("apple-touch-icon"))) return { kind: TOUCH, px: largest(link.sizes, APPLE_PX), dark };
  return rel.includes("icon") ? { kind: LINKED, px: largest(link.sizes, guessed(link.type, link.href)), dark } : null;
}

export function pageIcons(html, pageUrl, opts = {}) {
  const base = webUrl(attributes(BASE_TAG.exec(html)?.[1] ?? "").href ?? "", { ...opts, base: pageUrl })?.href ?? pageUrl;
  const icons = [];
  let manifest = null;
  for (const [, tag] of [...html.matchAll(LINK_TAG)].slice(0, MOST_LINKS)) {
    const link = attributes(tag), rel = (link.rel ?? "").toLowerCase().split(/\s+/);
    const url = link.href ? webUrl(link.href, { ...opts, base }) : null;
    if (!url) continue;
    if (rel.includes("manifest")) manifest ??= url;
    const icon = iconOf(link, rel);
    if (icon) icons.push({ ...icon, url });
  }
  return { icons, manifest };
}

export function manifestIcons(text, manifestUrl, opts = {}) {
  let list;
  try { list = JSON.parse(text)?.icons; } catch { return []; }
  if (!Array.isArray(list)) return [];
  return list.slice(0, MOST_LINKS).flatMap((x) => {
    const purpose = String(x?.purpose ?? "any").toLowerCase().split(/\s+/);
    const url = typeof x?.src === "string" ? webUrl(x.src, { ...opts, base: manifestUrl }) : null;
    if (!url || purpose.every((p) => p === "monochrome")) return [];
    return [{ kind: purpose.includes("any") ? INSTALLED : MASKED, px: largest(x.sizes, guessed(x.type, x.src)), dark: false, url }];
  });
}

const sharpness = (px) => Math.min(px, STORED_PX);
export const sharpEnough = (px) => px >= STORED_PX;

export function worthTrying(icons, pageHost) {
  const seen = new Set();
  return icons.filter((x) => sameSite(x.url.hostname, pageHost) && !seen.has(x.url.href) && seen.add(x.url.href))
    .sort((a, b) => sharpness(b.px) - sharpness(a.px) || Number(a.dark) - Number(b.dark) || a.kind - b.kind).slice(0, MOST_TRIED);
}
