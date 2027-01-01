import { setShared, InputState } from "../dom-stub.mjs";
import { both, text, modImp, ago, publishedUi, measuredScene, LANG, tr } from "./kit.mjs";
import { CHAT_SIZE } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";
import { coordinatorChat } from "./waits-you.mjs";
import { CFG, reportOf, knowLetters } from "./report-cards.mjs";

const D = text("coordinator-talks");
const { TALKS, SESSIONS, OWNER_ASKS } = await modImp("patchbay-chat", "chat/shared.js");

const WORLD = "fw", RECORD_BYTES = 1000, SECONDS_BETWEEN = 40;
const REPORT = (name) => reportOf(D.letters[name]);

function said([who, what], i) {
  const s = i * SECONDS_BETWEEN;
  if (who === "owner") return { record: user(s, what) };
  if (who === "agent") return { record: asst(`w${i}`, s, [{ type: "text", text: what }], "end_turn") };
  if (who === "brief") return { record: user(s, `<hc from="t20 ${tr("sidebar.coordinator")}">${what}</hc>`) };
  const letters = what.map(REPORT);
  return { record: user(s, letters.map((l) => l.text).join("\n\n")), letters };
}

const LEAD = { id: "lead", address: "t-lead" };
const sessionOf = (id) => ({ id, name: D.names[id], address: `t-${id}` });
const askOf = ([id, minutes], answers) => ({ id, at: ago(minutes), ...D.asks[id], to: "session", session: sessionOf(id),
  ...(answers?.[id] ? { answer: { at: ago(minutes), ...answers[id] } } : {}) });
const talkOf = ([id, minutes, over]) => ({ ...sessionOf(id), talk: true, state: "working", words: D.doing[id] ?? null, since: ago(minutes), turnAt: 1, ...over });

function talkChat(tk, dark, sample) {
  const lines = D.said[sample.said].map(said), name = tr("sidebar.coordinator"), list = (sample.asks ?? []).map((a) => askOf(a, sample.answers));
  const records = lines.map(({ record }, i) => ({ off: i * RECORD_BYTES, kind: "line", data: JSON.stringify(record) }));
  const c = coordinatorChat(tk, dark, { voice: { world: WORLD, name, lang: LANG, records }, list, opened: sample.opened });
  setShared("patchbay.ui", publishedUi(tk, dark, CFG));
  setShared(TALKS, { worlds: { [WORLD]: (sample.talks ?? []).map(talkOf) } });
  knowLetters(c, lines.flatMap((l) => l.letters ?? []));
  if (sample.opened) c.askInputs.set(`${WORLD}/${sample.opened}`, InputState.new({ placeholder: tr("chat.asks.ownTalk"), value: sample.own ? D.own[sample.own] : "" }));
  if (sample.folded) c.foldTalks(true);
  if (sample.topic) {
    const here = (session) => (session.id === sample.topic ? { ...session, address: c.addr } : session);
    setShared(SESSIONS, { rows: [{ ...LEAD, name, coordinates: WORLD }, here(sessionOf(sample.topic))] });
    setShared(TALKS, { worlds: { [WORLD]: sample.talks.map(talkOf).map(here) } });
    setShared(OWNER_ASKS, { worlds: { [WORLD]: list.map((ask) => ({ ...ask, session: here(ask.session) })) } });
  }
  return c;
}

const RESTS = { state: "idle" }, ASLEEP = { ...RESTS, asleep: true }, BLOCKED = { ...RESTS, parked: true };
const USUAL_HEIGHT = 600;
const STATES = {
  started: { said: "started", talks: [["letter", 1]] },
  asks: { said: "started", asks: [["letter", 3]], opened: "letter", own: "letter", talks: [["letter", 3, RESTS]] },
  answered: { said: "started", talks: [["letter", 1, { answered: true }]] },
  three: { height: 900, said: "three", asks: [["letter", 4]], opened: "letter", talks: [["letter", 4, RESTS], ["floor", 6]] },
  topic: { said: "topic", topic: "letter", asks: [["letter", 3]], opened: "letter", talks: [["letter", 3, RESTS]] },
  failed: { said: "started", asks: [["letter", 5]], answers: { letter: { text: D.own.letter, failed: tr("asks.failed.wake") } }, opened: "letter", talks: [["letter", 5, ASLEEP], ["floor", 7]], folded: true },
  asleep: { said: "asleep", asks: [["remind", 1500], ["news", 1620]], answers: { news: { text: D.own.news } }, opened: "remind", talks: [["remind", 1500, ASLEEP], ["news", 1620, ASLEEP]] },
  held: { said: "started", asks: [["letter", 5]], answers: { letter: { text: D.own.letter } }, opened: "letter", talks: [["letter", 5, { ...RESTS, parked: Date.now() }], ["floor", 7]], folded: true },
  noRoom: { said: "started", asks: [["letter", 5]], answers: { letter: { text: D.own.letter, noRoom: true } }, opened: "letter", talks: [["letter", 5, ASLEEP], ["floor", 7]], folded: true },
  draft: { said: "started", asks: [["letter", 5]], answers: { letter: { text: D.own.letter, draft: true } }, opened: "letter", talks: [["letter", 5, RESTS], ["floor", 7]], folded: true },
  many: { height: 820, said: "many", asks: D.many, opened: "letter", talks: [["floor", 6], ["loans", 11], ["archive", 14]], folded: true },
  special: { height: 820, said: "many", asks: [["poster", 30]], opened: "poster", talks: [["poster", 30, BLOCKED], ["floor", 6], ["poetry", 40, { ...RESTS, star: true }], ["archive", 50, { state: "waiting" }], ["loans", 90, ASLEEP]] },
};
const CASES = new Set(["failed", "held", "noRoom", "draft", "asleep", "many", "special"]);
for (const [state, { height = USUAL_HEIGHT, ...sample }] of Object.entries(STATES)) {
  both(`${CASES.has(state) ? "CoordinatorTalksCases" : "CoordinatorTalks"}_${state}`, { ...CHAT_SIZE, height }, (tk, dark) => ({ about: D.about, note: D.note[state], ...measuredScene((t, d) => talkChat(t, d, sample))(tk, dark) }));
}
