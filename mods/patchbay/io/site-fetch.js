import { exec } from "herdr";
import { ipInHost, isPublicIp, isVpnStandIn, pinned, resolvedIps, webUrl } from "../lib/site-address.js";

const MOST_REDIRECTS = 5;
const REQUEST_MS = 12000;
const CONNECT_ATTEMPTS_S = [2, 3, 5];
const CURL_LOST_CONNECTION = new Set([7, 18, 28, 35, 52, 55, 56, 92]);
const MOST_BYTES = 2 * 1024 * 1024;
const RESOLVE_MS = 10000;
const GENERIC_AGENT = "Mozilla/5.0";

export class SiteError extends Error {
  constructor(kind) { super(kind); this.kind = kind; }
}
const refuse = (kind) => { throw new SiteError(kind); };

async function run(program, args, timeout) {
  try { return await exec(program, args, { timeout }); } catch { return refuse("silent"); }
}

function timeLeft(deadline, most) {
  const ms = Math.min(most, deadline - Date.now());
  return ms > 0 ? ms : refuse("silent");
}

async function checkedIps(url, deadline) {
  const written = ipInHost(url.hostname);
  const ips = written ? [written] : resolvedIps((await run("dscacheutil", ["-q", "host", "-a", "name", url.hostname], timeLeft(deadline, RESOLVE_MS))).stdout);
  if (!ips.length) refuse("silent");
  if (!written && ips.some(isVpnStandIn)) refuse("vpn");
  if (!ips.every(isPublicIp)) refuse("closed");
  return ips;
}

const curlArgs = (url, ips, file, { connectS, ms }) => ["-q", "--silent", "--globoff", "--noproxy", "*", "--proto", "=http,https", "--connect-timeout", String(connectS),
  "--max-time", String(ms / 1000), "--max-filesize", String(MOST_BYTES), "--user-agent", GENERIC_AGENT,
  "--resolve", pinned(url, ips), "--output", file, "--write-out", "%{http_code}\n%{redirect_url}\n", "--url", url.href];

async function answered(url, file, deadline) {
  let requestMs = REQUEST_MS;
  for (const connectS of CONNECT_ATTEMPTS_S) {
    const ips = await checkedIps(url, deadline);
    const ms = timeLeft(deadline, requestMs);
    const started = Date.now();
    const target = `${file}-${connectS}`;
    const r = await run("curl", curlArgs(url, ips, target, { connectS, ms }), ms + 1000);
    if (r.code === 0) return { stdout: r.stdout, file: target };
    if (!CURL_LOST_CONNECTION.has(r.code)) refuse("none");
    requestMs -= Date.now() - started;
    if (requestMs <= 0) break;
  }
  return refuse("silent");
}

export async function download(first, file, { http, deadline, allowed = () => true }) {
  let url = first;
  for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
    if (!allowed(url)) refuse("none");
    const answer = await answered(url, `${file}-${hop}`, deadline);
    const [status, next] = answer.stdout.split("\n");
    if (!/^3\d\d$/.test(status) || !next) return { ok: status === "200", url, file: answer.file };
    url = webUrl(next, { http }) ?? refuse("closed");
  }
  return refuse("none");
}
