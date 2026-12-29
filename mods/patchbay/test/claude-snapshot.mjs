import { readFileSync, readdirSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { claudeParser } from "../lib/claude-log.js";
import { subagentSteps } from "../lib/claude-tasks.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);
export const logFiles = () => readdirSync(FIXTURES).filter((f) => /^claude-.*\.jsonl$/.test(f)).sort();

export function snapshot() {
  const out = {};
  for (const name of logFiles()) {
    const text = readFileSync(new URL(name, FIXTURES), "utf8");
    const parsed = {};
    for (const partial of [false, true]) {
      const p = claudeParser("s1", { partial });
      parsed[`partial=${partial}`] = text.split("\n").map((line) => { p.push(line); return JSON.stringify(p.facts()); });
    }
    out[name] = { ...parsed, steps: JSON.stringify(subagentSteps(text)), steps3: JSON.stringify(subagentSteps(text, 3)) };
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
