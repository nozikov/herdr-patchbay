import { spawnSync } from "node:child_process";
import { LOG } from "../log-script.js";
import { readReply } from "../log-reply.js";

export const PAGE_BYTES = String(8 << 20);
export const runLog = (...args) => {
  const r = spawnSync("sh", ["-c", LOG, "log", ...args.map(String)], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) throw new Error(r.stderr);
  return r.stdout;
};
export const readLog = (...args) => readReply(runLog(...args));
export const newest = (path) => readLog("newest", path, 200, PAGE_BYTES);
export const result = (off, calls, more = {}) => ({ off, kind: "result", data: JSON.stringify({ calls: [calls].flat(), ...more }) });
export const block = (from, to, rows = []) => [...rows, `@${from} ${to}`].join("\n");
export const reply = (...newestFirst) => ({ stdout: `log 1\n${newestFirst.join("\n")}\n` });
export const row = (off, line) => `=${off} ${line}`;
