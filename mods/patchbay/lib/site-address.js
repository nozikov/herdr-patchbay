const LONGEST = 2048;
const WEB = /^https?:\/\//i;
const PORTS = { "https:": "443", "http:": "80" };
const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const CLOSED_V4 = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3],
];

export function webUrl(text, { base, http = false } = {}) {
  let url;
  try { url = new URL(text, base); } catch { return null; }
  if (url.protocol !== "https:" && !(http && url.protocol === "http:")) return null;
  return url.username || url.password || !url.hostname || url.href.length > LONGEST ? null : url;
}

export const typedHttp = (typed) => /^\s*http:/i.test(String(typed ?? ""));

export function siteUrl(typed) {
  const text = String(typed ?? "").trim();
  if (!text || /\s/.test(text)) return null;
  if (!WEB.test(text) && text.includes("://")) return null;
  return webUrl(WEB.test(text) ? text : `https://${text}`, { http: typedHttp(text) });
}

const v4Number = (ip) => {
  const parts = V4.exec(ip)?.slice(1).map(Number);
  return parts?.every((n) => n < 256) ? parts.reduce((sum, n) => sum * 256 + n, 0) : null;
};
const inBlock = (n, [from, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4Number(from) / 2 ** (32 - bits));

function isPublicV6(ip) {
  const [first, second] = ip.split(":").map((x) => parseInt(x || "0", 16));
  const global = first >= 0x2000 && first < 0x3fff;
  const tunnelOrReserved = first === 0x2002 || (first === 0x2001 && (second < 0x200 || second === 0xdb8));
  return global && !tunnelOrReserved;
}

export function isPublicIp(ip) {
  if (ip.includes(":")) return isPublicV6(ip);
  const n = v4Number(ip);
  return n !== null && !CLOSED_V4.some((block) => inBlock(n, block));
}

const VPN_STAND_IN = ["198.18.0.0", 15];

export function isVpnStandIn(ip) {
  const n = v4Number(ip);
  return n !== null && inBlock(n, VPN_STAND_IN);
}

export function ipInHost(hostname) {
  if (hostname.startsWith("[")) return hostname.slice(1, -1);
  return V4.test(hostname) ? hostname : null;
}

export function resolvedIps(stdout) {
  const all = [...String(stdout ?? "").matchAll(/^ip(?:v6)?_address: (\S+)$/gm)].map((m) => m[1]);
  return [...all.filter((ip) => !ip.includes(":")), ...all.filter((ip) => ip.includes(":"))];
}

export const portOf = (url) => url.port || PORTS[url.protocol];

export function pinned(url, ips) {
  return `${url.hostname}:${portOf(url)}:${ips.map((ip) => (ip.includes(":") ? `[${ip}]` : ip)).join(",")}`;
}

const bareHost = (host) => host.replace(/^www\./, "");
const under = (host, parent) => host === parent || host.endsWith(`.${parent}`);

export function sameSite(host, page) {
  const a = bareHost(host), b = bareHost(page);
  return under(a, b) || (a.includes(".") && under(b, a));
}
