import { both, text, measuredScene } from "./kit.mjs";
import { chatView, sideView, CHAT_SIZE, SIDE_SIZE } from "./chat.mjs";

const D = text("side-branches");
const NAME = "SideBranches";
const rowsAt = (now, busy) => D.branches.map((b) => ({ id: b.id, title: b.title, usedAt: now + b.usedAt * 1000, busy: b.id === busy }));
const agentBandsAlwaysShown = (bar) => bar?.side === "agent";

const SHOWN = { addr: "t51", conv: null, resumed: false };

function branchView(tk, dark, options) {
  const o = { own: true, open: "b3", quote: "", ...options };
  const c = sideView(tk, dark, { own: o.own });
  const rows = rowsAt(Date.now(), o.busy);
  const shown = rows.find((b) => b.id === o.open);
  const entry = { ...c.branch, ...SHOWN, id: shown?.id ?? "n1", title: shown?.title ?? "", quote: o.quote, saved: Boolean(shown), rows };
  c.branch = o.listOnly ? { ...entry, id: null, addr: null, title: "" } : entry;
  c.branchRows = rows;
  c.branchListOpen = Boolean(o.listOnly || o.listOpen);
  c.branchOver = o.over ?? null;
  c.addr = o.listOnly ? null : c.addr;
  return c;
}

const side = (name, state, options) => both(`${name}_${state}`, SIDE_SIZE, (tk, dark) => ({
  about: D.about, note: D.notes[state], ...measuredScene((t, d) => branchView(t, d, options))(tk, dark) }));

side(NAME, "chat");
side(NAME, "list", { listOpen: true, over: "b2" });
side(NAME, "list-busy", { listOpen: true, busy: "b1" });
side(NAME, "list-only", { listOnly: true, open: null, busy: "b1" });
side(NAME, "new", { own: false, open: null });
side(NAME, "quote", { open: "b2", quote: D.quote });
both(`${NAME}_reply`, CHAT_SIZE, (tk, dark) => ({ about: D.about, note: D.notes.reply,
  ...measuredScene((t, d) => {
    const c = chatView(t, d, { answered: true, status: "idle" });
    c.canBranch = true;
    c.barAlways = agentBandsAlwaysShown;
    return c;
  })(tk, dark) }));
