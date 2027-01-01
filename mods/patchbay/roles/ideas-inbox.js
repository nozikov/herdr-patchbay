import { watchFolder, shared, readTextFile } from "herdr";
import { terminals } from "./now.js";
import { BY_COORDINATOR, IDEA_LIMITS, cleanRequest, addIdea, parseIdeas, removeIdea, describeIdea, moveIdea, ideaPrefill, newActs } from "../lib/ideas.js";
import { askerOf } from "../lib/state-summary.js";
import { parentOf } from "../lib/side.js";
import { signalAt } from "../lib/settings.js";
import { loadConfig, fileSize, makeInbox, inboxDir, listInbox, removeInbox, readIdeas, saveIdeas, IDEAS } from "../io.js";
import { LATE, IDEAS_ACT, IDEA_DONE, SESSIONS_BOARD } from "./shared.js";

const INBOX_POLL_MS = 60000;
const MAYBE_STILL_WRITTEN_MS = 5000;
const ABANDONED_RUN_MS = 30000;
const ACTS_WAIT_FOR_FILING_MS = 1000;
const NOTHING_FILED = null;
const WRITE_FAILED_FILES_KEPT = "kept";

const staysForNextRun = () => ({ skip: true });
const removedAs = (req) => ({ req });

const fileNameOf = (path) => path.slice(path.lastIndexOf("/") + 1);

function maybeStillWritten(path) {
  const at = Number(fileNameOf(path).split("-")[0]);
  return Number.isFinite(at) && Date.now() - at < MAYBE_STILL_WRITTEN_MS;
}

async function readInboxFile(path) {
  const size = await fileSize(path);
  if (size === null) return staysForNextRun();
  if (size > IDEA_LIMITS.file) return removedAs(null);
  let text = null;
  try { text = await readTextFile(path); } catch {}
  if (text === null) return staysForNextRun();
  let json;
  try { json = JSON.parse(text); } catch {
    if (maybeStillWritten(path)) return staysForNextRun();
  }
  let req = null;
  try { req = cleanRequest(json); } catch {}
  return removedAs(req);
}

function terminalByAddressTail(terminal) {
  return terminals().find((x) => typeof x?.address === "string" && x.address.endsWith(`/${terminal}`))?.address;
}

export function ideaAuthor(config, { terminal, cwd }) {
  return askerOf(config, shared(SESSIONS_BOARD)?.cards, { terminal, cwd }).coordinator ? BY_COORDINATOR : null;
}

export function requestParent(terminal) {
  return parentOf(terminals(), terminal) ?? (terminal ? parentOf(terminals(), terminalByAddressTail(terminal)) : null);
}

async function fileRequests(view, valid) {
  if (!valid.length) return NOTHING_FILED;
  const config = view.config ?? await loadConfig();
  const now = Date.now();
  const r = await saveIdeas((doc) => {
    let next = doc;
    for (const { id, req } of valid) {
      if (next.ideas.some((i) => i.id === id)) continue;
      next = addIdea(next, req, { config, id, now, parent: requestParent(req.terminal), by: ideaAuthor(config, req) });
    }
    return next;
  });
  if (r.ok) return parseIdeas(r.text ?? "").ideas.length;
  if (view.published[IDEAS] === undefined) view.publishIdeas((await readIdeas()).ideas.length);
  return WRITE_FAILED_FILES_KEPT;
}

const OPENING_ACTS = ["start", "issue"];

async function ideaWrites(view, { drop, describes, moves }) {
  if (!drop.length && !describes.length && !moves.length) return;
  const r = await saveIdeas((doc) => moves.reduce((d, a) => moveIdea(d, a.id, a.projectId, view.config),
    describes.reduce((d, a) => describeIdea(d, a.id, a.body), drop.reduce(removeIdea, doc))));
  if (!r.ok) console.log("patchbay: ideas: the removal of a done or deleted idea, a description or a new project was not written");
  if (r.ok && r.changed) view.publishIdeas(parseIdeas(r.text ?? "").ideas.length);
}

async function ideaOpens(view, opens) {
  if (!opens.length) return;
  const { ideas } = await readIdeas();
  for (const a of opens) {
    const prefill = ideaPrefill(ideas.find((i) => i.id === a.id), a.action, { config: view.config, lang: view.config.language });
    if (prefill) view.openNew(prefill.projectId, prefill);
  }
}

export const ideasInboxMethods = {
  initIdeas(cx) {
    this.ideasRun = null;
    this.ideasRunAt = 0;
    this.ideasAgain = false;
    cx.spawn(async (cx) => {
      await makeInbox();
      await this.ingestIdeas();
      for (;;) {
        try { await watchFolder(inboxDir()); } catch { return; }
        await cx.sleep(0);
        cx.spawn(async () => { await this.ingestIdeas(); });
      }
    });
    cx.timer.every(INBOX_POLL_MS, (cx) => cx.spawn(async () => this.ingestIdeas()));
  },

  ingestIdeas() {
    const age = Date.now() - this.ideasRunAt;
    if (this.ideasRun && age < ABANDONED_RUN_MS) { this.ideasAgain = true; return this.ideasRun; }
    if (this.ideasRun) console.log(`patchbay: ideas: filing run abandoned after ${Math.round(age / 1000)} s`);
    const run = this.ingestRun().finally(() => { if (this.ideasRun === run) this.ideasRun = null; });
    this.ideasRun = run;
    return run;
  },

  async ingestRun() {
    do {
      this.ideasRunAt = Date.now();
      this.ideasAgain = false;
      try { await this.fileIdeas(); } catch {}
    } while (this.ideasAgain);
  },

  async fileIdeas() {
    const paths = await listInbox();
    const valid = [];
    const removeAfterWrite = [];
    for (const path of paths) {
      const r = await readInboxFile(path);
      if (r.skip) continue;
      removeAfterWrite.push(path);
      if (r.req) valid.push({ id: fileNameOf(path).replace(/\.json$/, ""), req: r.req });
    }
    const count = await fileRequests(this, valid);
    if (count === WRITE_FAILED_FILES_KEPT) return;
    for (const path of removeAfterWrite) await removeInbox(path);
    const firstRun = this.published[IDEAS] === undefined;
    if (count !== NOTHING_FILED || firstRun) this.publishIdeas(count ?? (await readIdeas()).ideas.length);
  },

  publishIdeas(count) {
    this.share(IDEAS, { count, at: signalAt(shared(IDEAS)?.at, Date.now()) });
  },

  ideasActTick(cx) {
    if (!this.config) return null;
    const acts = newActs(shared(IDEAS_ACT), this.ideasActAt);
    if (acts.length) this.ideasActAt = acts.at(-1).at;
    const now = Date.now();
    const opens = acts.filter((a) => OPENING_ACTS.includes(a.action) && now - a.at <= LATE);
    const drop = acts.filter((a) => a.action === "delete").map((a) => a.id);
    const describes = acts.filter((a) => a.action === "describe");
    const moves = acts.filter((a) => a.action === "project");
    const done = shared(IDEA_DONE);
    if (typeof done?.at === "number" && done.at > this.ideaDoneAt) {
      this.ideaDoneAt = done.at;
      if (typeof done.id === "string" && done.id) drop.push(done.id);
    }
    if (!opens.length && !drop.length && !describes.length && !moves.length) return null;
    return cx.spawn(async (cx) => {
      try {
        await Promise.race([this.ingestIdeas(), cx.sleep(ACTS_WAIT_FOR_FILING_MS)]);
        await ideaWrites(this, { drop, describes, moves });
        await ideaOpens(this, opens);
      } catch {}
    });
  },
};
