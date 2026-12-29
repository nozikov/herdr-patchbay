import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { codexParser } from "../lib/codex-log.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);
export const logFiles = () => readdirSync(FIXTURES).filter((f) => /^codex-.*\.jsonl$/.test(f)).sort();

export function snapshot() {
  const out = {};
  for (const name of logFiles()) {
    const p = codexParser();
    out[name] = readFileSync(new URL(name, FIXTURES), "utf8").split("\n").map((line) => { p.push(line); return JSON.stringify(p.facts()); });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
