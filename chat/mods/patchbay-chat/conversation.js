import { adapterFor } from "./agents/index.js";
import { parse, tagOf } from "./agents/words.js";
import { L } from "./agents/steps.js";
import { Calls, forgetOldest } from "./calls.js";

const TURNS_KEPT = 400, QUESTIONS_KEPT = 20, SENDS_KEPT = 50;
const NO_REPLY_MARK = /^\s*<\/?no-reply\b/;

export const spokenBy = (text) => String(text ?? "").split("\n").filter((line) => !tagOf(line) && !NO_REPLY_MARK.test(line)).join("\n").trim();

const given = (patch) => Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
const stepOf = (id, { kind, lines, count = 1, model, diff, made, seen }) => ({ id, kind, lines, count, ...given({ model, diff: diff || undefined, made: made || undefined, seen: seen || undefined }) });
const thoughtStep = (ms) => ({ kind: "think", lines: [L("tool.thought", { secs: Math.max(1, Math.round(ms / 1000)) })] });

const ON_EVENT = {
  person(conv, { id, uuid, midTurn, text, from, at, images = 0, files }) {
    const said = Boolean(text || images);
    if (said) {
      if (!midTurn) conv.beginTurn(at);
      conv.add({ kind: "user", id, text, from, at, images, ...(files?.length ? { files } : {}) });
    }
    if (!midTurn) conv.lastPerson = said ? { uuid, item: conv.items.at(-1) } : null;
  },
  pictures({ lastPerson }, { after, files }) {
    if (after && lastPerson?.uuid === after) lastPerson.item.files = [...(lastPerson.item.files ?? []), ...files];
  },
  typed: (conv, { id, text, at }) => conv.add({ kind: "user", id, text, at }),
  reply(conv, { id, part, text, at }) {
    const said = spokenBy(text), last = conv.items.at(-1);
    if (!said) return;
    if (part !== undefined && conv.lastReply?.part === part && conv.lastReply.item === last) { last.text += `\n\n${said}`; return; }
    conv.add({ kind: "agent", id, text: said, at });
    conv.lastReply = { part, item: conv.items.at(-1) };
  },
  note(conv, { id, text, at }) {
    const said = spokenBy(text);
    if (said) conv.add({ kind: "agent", note: true, id, text: said, at });
  },
  error: (conv, { id, text }) => conv.add({ kind: "error", id, text }),
  thinking(conv, { on }) { conv.thinking = on; },
  thought(conv, { off, ms }) {
    if (ms > 0 && Number.isFinite(ms)) conv.addStep(`think${off}`, off, thoughtStep(ms));
  },
  call: (conv, { id, off, step, at }) => conv.beginCall(id, off, step, at),
  question(conv, { id, item }) {
    conv.add(item);
    conv.questions.set(id, item);
    forgetOldest(conv.questions, QUESTIONS_KEPT);
  },
  result: (conv, event) => conv.endCall(event),
  model(conv, { patch }) { conv.meta = { ...conv.meta, ...given(patch) }; },
  spent({ turn }, { at, part, tokens, over }) {
    if (!turn) return;
    if (at !== undefined) turn.end = Math.max(turn.end, at);
    if (over !== undefined) turn.done = over;
    if (Number.isFinite(tokens)) turn.tokens.set(part, Math.max(turn.tokens.get(part) ?? 0, tokens));
  },
};

export class Conversation {
  constructor(kind) {
    this.kind = kind;
    this.ad = adapterFor(kind);
    this.tasks = this.ad?.tasks?.() ?? null;
    this.items = [];
    this.turns = [];
    this.meta = {};
    this.rev = 0;
    this.calls = new Calls();
    this.questions = new Map();
    this.sends = new Map();
    this.lastPerson = this.lastReply = null;
    this.thinking = false;
  }

  get turn() {
    return this.turns.at(-1) ?? null;
  }

  get doing() {
    const call = this.calls.newest();
    if (call?.doing) return call.doing;
    return this.thinking ? L("doing.thinking") : null;
  }

  get waiting() {
    return Boolean(this.calls.newest()?.waiting);
  }

  unanswered() {
    return [...this.calls.running].map(([id, { off }]) => ({ id, off }));
  }

  add(item) {
    this.items.push(item);
    if (this.turn) this.turn.last = item.id;
  }

  beginTurn(at) {
    this.turns.push({ start: at, end: 0, tokens: new Map(), last: null, done: false });
    if (this.turns.length > TURNS_KEPT) this.turns.shift();
    this.calls.clearRunning();
    this.thinking = false;
  }

  addStep(id, off, step) {
    const row = this.items.at(-1), added = stepOf(id, step);
    if (row?.kind === "tools" && !row.card && !step.card) row.steps.push(added);
    else if (step.card) this.add({ kind: "tools", id: `t${off}.${id}`, steps: [added], card: true });
    else this.add({ kind: "tools", id: `t${off}`, steps: [added] });
    return added;
  }

  beginCall(id, off, step, at) {
    if (!step) return;
    if (step.sent) {
      this.sends.set(id, { ...step.sent, at });
      forgetOldest(this.sends, SENDS_KEPT);
    }
    this.calls.begin(id, { step: this.addStep(id, off, step), off, doing: step.doing, waiting: step.waiting });
    this.thinking = false;
  }

  endCall({ id, off, pictures = 0, failed = false, answered = false, model }) {
    const question = this.questions.get(id);
    if (question) question.closed = answered ? "answered" : question.closed ?? "dismissed";
    const step = this.calls.end(id)?.step;
    if (step) Object.assign(step, { out: off }, pictures ? { pics: pictures } : {}, model ? { model } : {});
    const sent = this.sends.get(id);
    this.sends.delete(id);
    if (sent && !failed) this.addSent(id, off, sent);
  }

  addSent(call, off, { text, files, at }) {
    const last = this.items.at(-1);
    const place = last?.kind === "sent" && last.off === off ? `${this.items.length}.` : "";
    this.add({ kind: "sent", id: `f${place}${off}`, off, call, text, files, at });
  }

  apply(events) {
    for (const event of events ?? []) ON_EVENT[event.type](this, event);
  }

  feed(records) {
    for (const record of records) this.feedOne(record);
  }

  feedOne({ kind, off, data }) {
    if (!this.ad) return;
    this.rev++;
    if (kind === "long") { this.feedLong(off, data); return; }
    const line = parse(data);
    if (!line || typeof line !== "object") return;
    if (kind === "result") this.feedResult(off, line);
    else {
      this.tasks?.feed(line);
      this.apply(this.ad.read(line, off));
    }
  }

  feedResult(off, { calls, failed, pictures, launched }) {
    this.tasks?.results({ calls, failed, launched });
    for (const id of calls) this.endCall({ id, off, failed, pictures, model: launched?.model });
  }

  feedLong(off, data) {
    const [name, ...fields] = data.split("\x1f");
    if (!name) return;
    const input = {};
    for (let i = 0; i < fields.length; i += 2) input[fields[i]] = unescaped(fields[i + 1]);
    this.beginCall(`big${off}`, off, this.ad.bigCall(name, input) ?? { kind: "tool", lines: [L("tool.used", { name })] });
  }
}

function unescaped(raw) {
  return parse(`"${raw.replace(/\\$/, "")}"`) ?? raw;
}

const STOPPED = new Set(["idle", "done"]);
const hasFooter = (turn, newest, status) => turn.last && turn.start > 0 && turn.end >= turn.start && (turn.done || !newest || STOPPED.has(status));

export function turnEnds(conv, status) {
  const turns = conv?.turns ?? [], ends = new Map();
  for (const turn of turns) {
    if (!hasFooter(turn, turn === turns.at(-1), status)) continue;
    ends.set(turn.last, { ms: turn.end - turn.start, tokens: [...turn.tokens.values()].reduce((a, b) => a + b, 0) });
  }
  return ends;
}

const BUDGET_MS = 15;
export async function inShifts(list, each, pause, clock = Date.now) {
  let began = clock();
  for (const one of list) {
    each(one);
    if (clock() - began < BUDGET_MS) continue;
    await pause();
    began = clock();
  }
}

export async function feedAsync(conv, records, pause, clock) {
  await inShifts(records, (record) => conv.feedOne(record), pause, clock);
  return conv;
}
