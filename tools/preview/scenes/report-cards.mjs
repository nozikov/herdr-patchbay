import { setShared } from "../dom-stub.mjs";
import { both, text, imp, modImp, tr, HOME, parseConfig, publishedUi, measuredScene } from "./kit.mjs";
import { CONFIG_JSON } from "./fixtures.mjs";
import { CHAT_SIZE, chatView } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";

const CHAT_MOD = "patchbay-chat";
const D = text("report-cards");
const { Conversation } = await modImp(CHAT_MOD, "conversation.js");
const { recordIn } = await modImp(CHAT_MOD, "report-card.js");
const { lettersOf, keyOfLetter } = await modImp(CHAT_MOD, "letters.js");
const { reportText } = await imp("lib/coordinator-report.js");
const { blockedText, unblockedText } = await imp("lib/block-news.js");
const { cardRecord, letterKey } = await imp("lib/report-card.js");

const WORLD = "fw", ADDRESS = "t9", ANSWERED_AFTER_SECONDS = 30, RECORD_BYTES = 1000;
export const CFG = parseConfig(JSON.stringify({ ...CONFIG_JSON, worlds: CONFIG_JSON.worlds.map((w) => (w.id === WORLD ? { ...w, picture: "w-1-eastley.png" } : w)) }), HOME);
const projectOf = ({ world, project }) => CFG.worlds.find((w) => w.id === world).projects.find((p) => p.id === project);

function cardFrom(sample) {
  const project = projectOf(sample), root = project.worktreeRoots?.[0] ?? `${HOME}/.herdr/worktrees/${project.id}`;
  return { id: sample.name, address: ADDRESS, name: sample.name, worldId: sample.world, projectId: sample.project, task: sample.task, branch: sample.branch,
    dir: sample.dir ? `${root}/${sample.name}` : project.folder };
}
const nameOf = (sample) => projectOf(sample).name || projectOf(sample).id;
export const reportOf = (r) => ({ text: reportText(cardFrom(r), r.text, nameOf(r), r.state), record: cardRecord(CFG, cardFrom(r), r.state) });
export const blockOf = (sample, reason) => ({ text: blockedText(cardFrom(sample), reason, nameOf(sample)), record: cardRecord(CFG, cardFrom(sample), "blocked", { reason }) });
const liftOf = (sample) => ({ text: unblockedText(cardFrom(sample), nameOf(sample)), record: cardRecord(CFG, cardFrom(sample), "unblocked") });

const CHATS = {
  bundle: { messages: [D.reports.map(reportOf)], ask: D.bundleText, answer: D.bundleAnswer },
  blocks: { messages: [[blockOf(D.blocked, D.blocked.reason), blockOf(D.quiet, ""), liftOf(D.quiet)]], ask: D.blocksText, answer: D.blocksAnswer },
  old: { messages: [[{ text: D.oldReports }]], ask: D.bundleText, answer: D.oldAnswer },
};

function records({ messages, ask, answer }) {
  const said = messages.map((letters, i) => user(i + 1, letters.map((l) => l.text).join("\n\n")));
  return [user(0, ask), ...said, asst("w1", ANSWERED_AFTER_SECONDS, [{ type: "text", text: answer }], "end_turn")]
    .map((record, i) => ({ off: i * RECORD_BYTES, kind: "line", data: JSON.stringify(record) }));
}

export function knowLetters(c, letters) {
  c.letterCards = new Map(letters.filter((l) => l.record).map((l) => [letterKey(l.text), recordIn(JSON.stringify(l.record))]));
  for (const x of c.conv.items) if (x.kind === "user") lettersOf(x)?.filter((l) => l.kind === "report").forEach(keyOfLetter);
}

function coordinatorChat(tk, dark, sample) {
  const c = chatView(tk, dark, { answered: true });
  setShared("patchbay.ui", publishedUi(tk, dark, CFG));
  setShared("patchbay.sessions", { rows: [{ address: c.addr, name: tr("sidebar.coordinator"), coordinates: WORLD, world: CFG.worlds.find((w) => w.id === WORLD).name }] });
  c.conv = new Conversation(c.kind);
  c.conv.feed(records(sample));
  knowLetters(c, sample.messages.flat());
  c.opened.add(c.conv.items[1].id);
  return c;
}

const SIZE = { ...CHAT_SIZE, height: 720 };
for (const [state, sample] of Object.entries(CHATS)) {
  both(`report-cards_${state}`, SIZE, (tk, dark) => ({ about: D.about, note: D[state], ...measuredScene((t, d) => coordinatorChat(t, d, sample))(tk, dark) }));
}
