import antigravity from "./antigravity/index.js";
import claude from "./claude/index.js";
import codex from "./codex/index.js";
import opencode from "./opencode/index.js";
import pi from "./pi/index.js";

const ADAPTERS = new Map([["claude", claude], ["codex", codex], ["opencode", opencode], ["pi", pi], ["antigravity", antigravity]]);
const KINDS = new Map([["claude-code", "claude"], ["claude", "claude"], ["codex", "codex"], ["opencode", "opencode"], ["pi", "pi"],
  ["antigravity", "antigravity"], ["agy", "antigravity"]]);

export const adapterFor = (kind) => ADAPTERS.get(kind) ?? null;
export const kindOf = (app, name) => KINDS.get(app) ?? KINDS.get(name) ?? null;
export const programName = (t) => String(t?.foreground?.argv?.[0] ?? t?.foreground?.name ?? "").split("/").pop();
