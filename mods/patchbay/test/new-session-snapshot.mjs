import { pathToFileURL } from "node:url";
import { parseConfig } from "../lib/config.js";
import { planSession } from "../lib/new-session.js";

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ version: 1, defaultAgent: "claude", chat: { defaultModel: "opus" }, worlds: [{ id: "w", projects: [
  { id: "p", type: "code-product", folder: "~/w/p", repos: ["~/w/p2"] },
  { id: "b", type: "code-work", folder: "~/w/b", baseBranch: "develop" }] }] }), HOME);
const EX = {
  home: `${HOME}/`, branches: ["main", "develop", "feature/AB-5-old"], remotes: ["main", "develop"], originHead: "main", current: "main",
  sessions: [{ cwd: `${HOME}/w/p`, branch: "other" }, { cwd: `${HOME}/w/b/sub`, branch: "develop" }],
  programs: [{ key: "claude", run: ["claude"] }, { key: "codex", run: ["codex"], installed: true }],
};
const TYPED = { branch: " feature/AB-9-typed ", task: " AB-1 ", from: "develop", firstMessage: " hi ", agent: "codex", repo: `${HOME}/w/p2` };

export function cases() {
  const out = [];
  for (const projectId of ["p", "b"]) {
    for (const where of ["project", "worktree"]) {
      for (const existing of [false, true]) {
        for (const review of ["", " gitlab:x!1 "]) {
          for (const idea of ["", " i1 "]) {
            for (const typed of [false, true]) {
              const input = { name: " CSV export ", projectId, where, existing, review, idea, ...(typed ? TYPED : {}) };
              out.push({ input, plan: JSON.stringify(planSession(input, CFG, EX)) });
            }
          }
        }
      }
    }
  }
  return out;
}

export const snapshot = () => cases().map((c) => c.plan);

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
