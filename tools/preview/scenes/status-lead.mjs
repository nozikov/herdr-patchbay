import { v_flex } from "../dom-stub.mjs";
import { both, text, tr, imp, LANG, handlers, ago, buildStatus, sidebarHost, railView, railModel } from "./kit.mjs";
import { picturedWorlds, S } from "./fixtures.mjs";

const D = text("status-lead");
const { worldFilter } = await imp("lib/world-filter.js");
const { splitLead, leadRow } = await imp("lib/lead.js");
const { railWorld } = await imp("ui/world-pick.js");
const { railLead } = await imp("ui/lead.js");

const LED = "fw", PLAIN = "os", QUESTIONS = 3, SLEPT_MINUTES = 300, ASKED_MINUTES = 6;
const SIDE = { width: 288, height: 520, bg: (tk) => tk.color.side };
const SHORT = { ...SIDE, height: 300 }, NARROW = { ...SIDE, width: 200 }, RAIL = { ...SIDE, width: 44, height: 420 };

const { config: CFG, coordinatorOf } = picturedWorlds(D.worlds);
const LEADS = Object.fromEntries(Object.entries(D.states).map(([name, row]) => [name, coordinatorOf(row)]));
LEADS.waiting.asks = { n: QUESTIONS, text: LEADS.waiting.question, at: ago(ASKED_MINUTES) };
LEADS.asleep.asleep = { at: ago(SLEPT_MINUTES) };
LEADS.blocked = { ...LEADS.asleep, asleep: undefined, parked: { at: ago(SLEPT_MINUTES), reason: D.blocked } };
const PLAIN_LEAD = coordinatorOf(D.others.find(([world]) => world === PLAIN));
const WORK = D.sessions.map((row) => S(row)), PLAIN_WORK = D.openSource.map((row) => S(row));

function modelOf(sessions, picked, { by = "state", missing = "none" } = {}) {
  const { sessions: chosen, world } = worldFilter(sessions, CFG, picked);
  const { session, rest } = splitLead(chosen, picked);
  const lead = session ? { kind: "row", worldId: picked, ...leadRow(session, CFG, { t: tr }) } : { kind: missing, worldId: picked };
  return { tab: "status", by, waiting: world.waiting, world, lead, worlds: [], status: buildStatus(rest, CFG, { t: tr, by }) };
}
const scene = (name, size, build) => both(`status-lead_${name}`, size, (tk) => ({ about: D.about, note: D.note[name], build: () => build(tk) }));
const led = (name, size, state, options) => scene(name, size, (tk) => sidebarHost(tk, modelOf([LEADS[state], ...WORK], LED, options)));

for (const state of ["waiting", "working", "unread", "asleep"]) led(state, SIDE, state);
for (const missing of ["none", "starting", "looking"]) scene(missing, SHORT, (tk) => sidebarHost(tk, modelOf(PLAIN_WORK, PLAIN, { missing })));
scene("no-picture", SHORT, (tk) => sidebarHost(tk, modelOf([PLAIN_LEAD, ...PLAIN_WORK], PLAIN)));
led("blocked", SIDE, "blocked");
scene("alone", SHORT, (tk) => sidebarHost(tk, modelOf([PLAIN_LEAD], PLAIN)));
led("by-project", SIDE, "working", { by: "project" });
led("narrow", NARROW, "waiting");
scene("rail", RAIL, (tk) => {
  const m = modelOf([LEADS.waiting, ...WORK], LED), h = handlers();
  return v_flex().size_full().bg(tk.color.side).children([...railWorld(m.world, tk, tr, h), ...railLead(m.lead, tk, h), ...railView(railModel(m.status), tk, LANG, h)]);
});
