import "./stubs/hooks.mjs";
import { readFileSync } from "node:fs";
import { mock } from "node:test";
import { pathToFileURL } from "node:url";
import { RowHeights } from "../row-heights.js";

const { default: Chat } = await import("../main.js");
const { Conversation } = await import("../conversation.js");
const { uiOf } = await import("../lib.js");

const BRANCH = { addr: "t51", session: null, parent: "p-1", parentAddr: "t7", name: "Branch", startedAt: 0 };

function logRecords(text) {
  const out = [];
  let off = 0;
  for (const line of text.split("\n")) {
    if (line.trim()) out.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  return out;
}

const LONG_LOG = new URL("./fixtures/claude-long.jsonl", import.meta.url);

export function chat(over = {}) {
  const conv = new Conversation("claude");
  conv.feed(logRecords(readFileSync(LONG_LOG, "utf8")));
  const c = Object.create(Chat.prototype);
  Object.assign(c, { tk: uiOf(null), conv, tail: { start: 0 }, opened: new Set(), results: new Map(), unfolded: new Set(), workOpen: new Set(),
    natural: new Map(), heights: new RowHeights(), measureGen: 0, width: 900, addr: null, queues: new Map(), ...over });
  c.status = () => null;
  return c;
}

export const chatOf = (items) => chat({ conv: { items, turns: [] } });

const STEPS = (id, n) => Array.from({ length: n }, (_, i) => ({ id: `${id}s${i}`, kind: "read", count: 1, lines: [{ key: "doing.read", params: { name: `f${i}.js` } }] }));
function withWhatTheLogLacks(status, over = {}) {
  const at = Date.UTC(2026, 10, 12, 17);
  const items = [
    { kind: "user", id: "m1", at, text: "Look at these two", images: 2 },
    { kind: "user", id: "m2", at: at + 1000, from: "t7 herd-12-fix-login", text: "Please check the tests" },
    { kind: "tools", id: "m3", at: at + 2000, steps: STEPS("m3", 2) },
    { kind: "ask", id: "m4", at: at + 3000, text: "Keep the summary?", closed: "answered" },
    { kind: "ask", id: "m5", at: at + 4000, text: "Or only the number?" },
    { kind: "agent", id: "m6", at: at + 5000, text: "Done." },
    { kind: "tools", id: "m7", at: at + 6000, steps: STEPS("m7", 4) },
  ];
  const c = chat({ conv: { items, turns: [] }, tail: { start: 500 }, ...over });
  c.status = () => status;
  c.busy = () => status;
  return c;
}
function withWhatTheLogLacksOpened() {
  const c = withWhatTheLogLacks("idle");
  for (const id of ["m2", "m3"]) c.opened.add(id);
  for (const s of c.conv.items[2].steps) c.results.set(s.id, { key: "tool.none" });
  return c;
}

const unfoldAll = (c) => { for (const x of c.conv.items) if (x.kind === "agent") c.unfolded.add(x.id); return c; };

function unfoldedWithFirstToolsRowOpened() {
  const c = unfoldAll(chat());
  const tools = c.conv.items.find((x) => x.kind === "tools");
  if (tools) {
    c.opened.add(tools.id);
    for (const s of tools.steps) c.results.set(s.id, { key: "tool.none" });
  }
  return c;
}

const entries = (c) => c.rows().map((x) => ({ id: x.id, kind: x.kind, key: c.key(x), guess: c.guess(x), h: x.h ?? null,
  top0: Boolean(x.top0), bot0: Boolean(x.bot0), bar: x.bar ? c.barLayout(x.bar).parts : null }));

export function snapshot() {
  const tz = process.env.TZ;
  process.env.TZ = "UTC";
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 10, 12, 18) });
  try {
    const working = chat();
    working.status = () => "working";
    return {
      folded: entries(chat()),
      opened: entries(unfoldedWithFirstToolsRowOpened()),
      working: entries(working),
      narrow: entries(chat({ width: 380 })),
      side: entries(chat({ width: 380, side: true, branch: BRANCH, sideCut: 0 })),
      made: entries(withWhatTheLogLacks("working")),
      madeOpened: entries(withWhatTheLogLacksOpened()),
    };
  } finally {
    mock.timers.reset();
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(snapshot(), null, 1));
