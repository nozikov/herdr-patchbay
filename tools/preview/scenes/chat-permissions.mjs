import { readFileSync } from "node:fs";
import { both, text as catalog, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";

const { adapterFor } = await import("../../../mods/patchbay-chat/agents/index.js");
const { askOf } = await import("../../../mods/patchbay-chat/permit-ask.js");
const { newAnswer, withPick } = await import("../../../mods/patchbay-chat/questions.js");

const D = catalog("chat-permissions");
const SIZE = { width: 760, height: 700, bg: (tk) => tk.color.panel, measure: "m0-" };
const FIXTURES = new URL("../../../mods/patchbay-chat/test/fixtures/", import.meta.url);
const ad = adapterFor("claude").permissions;
const screen = (name) => readFileSync(new URL(`screens/claude-permit-${name}.txt`, FIXTURES), "utf8");
const CALLS = readFileSync(new URL("claude-permits.jsonl", FIXTURES), "utf8").trim().split("\n").flatMap(ad.callsOf);
const UNSURE = "Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal. Read the command, and don't go ahead if you can't tell what it does.";
const CLOCK = "Claude Code will automatically block this request in 1:36, to avoid holding up an unattended session";
const warned = (text) => text.replace("\n Do you want", `\n \u2502 ${UNSURE}\n \u26a0 ${CLOCK}\n\n Do you want`);

const STATES = {
  bash: { text: screen("bash") },
  long: { text: warned(screen("long-low")), pick: 0 },
  open: { text: screen("long-low"), open: true },
  edit: { text: screen("edit"), pick: 1 },
  mcp: { text: screen("mcp") },
  fetch: { text: screen("fetch") },
  server: { text: screen("mcp-narrow"), pick: 1 },
  changed: { text: screen("bash"), note: "permit.changed" },
  cut: { text: screen("long-low"), calls: [] },
};

function asking(tk, dark, { text, pick, open, note, calls = CALLS }) {
  const c = chatView(tk, dark, { status: "blocked", width: SIZE.width });
  c.conv.items = [{ kind: "user", id: "u1", text: D.ask, at: c.conv.items[0].at ?? 0 }];
  c.permit = askOf(ad.requestOf(ad.read(text), calls), c.addr, ad.wordsFor, c.tk.text);
  const blank = newAnswer(c.permit);
  c.ans = pick === undefined ? blank : withPick(blank, 0, pick);
  if (note) c.ansNote = { text: c.tk.text[note], until: Infinity };
  if (open) c.permitOpen = c.permit.id;
  return c;
}

for (const [name, state] of Object.entries(STATES)) {
  const draw = measuredScene((tk, dark) => asking(tk, dark, state));
  both(`ChatPermission_${name}`, SIZE, (tk, dark) => ({ about: D.about, note: D.notes[name], ...draw(tk, dark) }));
}
