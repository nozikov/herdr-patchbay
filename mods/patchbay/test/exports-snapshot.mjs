import { pathToFileURL } from "node:url";

export const PATHS = ["io.js", "ui/sidebar.js", "lib/settings.js", "lib/trackers.js", "lib/claude-log.js", "lib/store.js"];

export const typesOf = (ns) => Object.fromEntries(Object.keys(ns).sort().map((k) => [k, typeof ns[k]]));

export async function snapshot() {
  const out = {};
  for (const p of PATHS) out[p] = typesOf(await import(new URL(`../${p}`, import.meta.url)));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(await snapshot(), null, 1)}\n`);
