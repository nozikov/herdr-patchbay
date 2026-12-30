import { shared, setShared } from "herdr";
import { agents, run, spaces, terminals } from "./now.js";
import { NEWS_KEEP_MS, PHASES, askerNow, bornTab, openedTab } from "../lib/start-queue.js";
import { CLOSED_EARLY, failedNews, heldNews, silentNews, startedNews, unsureNews } from "../lib/queue-texts.js";
import { START_CLAIM_MS } from "../lib/coordinator-start.js";
import { REPORT_KEEP_MS, reportTarget } from "../lib/coordinator-report.js";
import { tabOfTerm } from "../lib/term-place.js";
import { FIRST } from "../lib/first-message.js";
import { pushPending } from "./new-create.js";
import { allTabs } from "./start-queue.js";
import { SETTLE_MS, canTell, coreIsReady } from "./queue-lease.js";
import { hearsAnswer } from "./queue-start.js";
import { writeAnswer } from "../io.js";
import { PENDING } from "./shared.js";

const SILENT_MAX_MS = 600000;
const AT_WORK = new Set(["working", "waiting", "done"]);

const listOf = (key) => (Array.isArray(shared(key)) ? shared(key) : []);
const isItsOwn = (item) => (card) => card.startedBy === item.worldId && card.projectId === item.projectId && card.name === item.name && !(item.opening?.known ?? []).includes(card.id);
const bornHere = (item, cards) => cards.filter(isItsOwn(item)).find((card) => !card.closed && card.address);

function handOver(item, tab, cards) {
  const { text, cwd, record } = item.opening;
  const isOurs = (entry) => (entry.tab ? entry.tab === tab : entry.name === item.name && entry.startedBy === item.worldId);
  const isKnown = cards.some((card) => card.tab === tab && card.startedBy);
  if (!isKnown && !listOf(PENDING).some(isOurs)) pushPending({ at: Date.now(), cwd, ...record, startedBy: item.worldId, startedFrom: (askerNow(cards, item.parent) ?? item.parent).id, tab });
  const first = listOf(FIRST).find((entry) => isOurs(entry) && entry.text === text);
  if (first || !text) return first?.at ?? item.since;
  const space = spaces().find((candidate) => (candidate.tabs ?? []).some((x) => x.id === tab))?.id;
  setShared(FIRST, [...listOf(FIRST), { at: item.since, text, cwd, space, tab, startedBy: item.worldId, name: item.name, out: { at: item.since, typed: text } }]);
  return item.since;
}

function tabOpened(view, item, cards) {
  const tabs = allTabs(), named = openedTab(tabs, item.opening)?.id;
  if (named) return named;
  const taken = view.queue.items.filter((other) => other.id !== item.id && other.tab).map((other) => other.tab);
  const born = tabs.find((tab) => tab.id === bornTab(terminals(), item.opening, taken));
  if (born && !born.named) run("tab.rename", { id: born.id, name: item.name });
  return born?.id ?? bornHere(item, cards)?.tab ?? null;
}

const addressOf = (tab) => terminals().find((term) => !term.parent && tabOfTerm(term) === tab)?.address;
const isThere = (tab) => Boolean(tab) && allTabs().some((x) => x.id === tab);

function followOpening(view, item, cards) {
  if (!canTell(view)) return null;
  const tab = tabOpened(view, item, cards);
  if (!tab) return { phase: PHASES.waiting, since: Date.now(), opening: null };
  view.queueSeen.add(item.id);
  const news = startedNews(item, addressOf(tab)), heard = hearsAnswer(item);
  return { phase: PHASES.opened, tab, first: handOver(item, tab, cards), ask: null, news: heard ? null : news, answered: heard ? { name: item.ask.name, text: news } : null };
}

const changeFirst = (at, change) => setShared(FIRST, listOf(FIRST).flatMap((entry) => (entry.at === at ? change(entry) : [entry])));
const closedEarly = (item) => ({ phase: PHASES.failed, since: Date.now(), force: false, held: false, reason: { text: CLOSED_EARLY, key: "queue.failed.closed" }, news: failedNews(item, CLOSED_EARLY) });

function isSettled(item, tab, cards) {
  if (tab && coreIsReady() && !isThere(tab)) return true;
  const card = cards.find((x) => x.tab === tab && !x.closed);
  return AT_WORK.has(card?.state) || Date.now() - item.since >= START_CLAIM_MS;
}

function followLost(view, item, tab, entry) {
  if (entry.lost === "closed" && !canTell(view)) return null;
  if (entry.lost === "closed" && isThere(tab)) {
    changeFirst(entry.at, ({ lost: _lost, ...kept }) => [kept]);
    return null;
  }
  changeFirst(entry.at, () => []);
  return entry.lost === "closed" ? closedEarly(item) : { phase: PHASES.over, news: unsureNews(item, addressOf(tab)) };
}

function isSilentTooLong(view, item, address) {
  if (!canTell(view) || agents().some((agent) => agent.address === address && agent.status != null)) {
    view.queueSilent.delete(item.id);
    return false;
  }
  const since = view.queueSilent.get(item.id) ?? Date.now();
  view.queueSilent.set(item.id, since);
  return Date.now() - since >= SILENT_MAX_MS;
}

function giveBackSilent(view, item, address, entry) {
  view.queueSilent.delete(item.id);
  changeFirst(entry.at, () => []);
  const news = entry.out ? unsureNews(item, address) : silentNews(item, address, SILENT_MAX_MS / 60000);
  return { phase: PHASES.returned, since: Date.now(), held: false, news };
}

function followFirst(view, item, tab, entry) {
  if (entry.lost) return followLost(view, item, tab, entry);
  if (!entry.heldAt) return null;
  const address = addressOf(tab);
  if (isSilentTooLong(view, item, address)) return giveBackSilent(view, item, address, entry);
  return !item.held && !item.news ? { held: true, news: heldNews(item, address) } : null;
}

function followAfterReload(view, item, tab, cards) {
  if (!canTell(view)) return null;
  view.queueSeen.add(item.id);
  if (isThere(tab)) return { tab, first: handOver(item, tab, cards) };
  changeFirst(item.first, () => []);
  return cards.some(isItsOwn(item)) ? { phase: PHASES.over } : closedEarly(item);
}

function followOpened(view, item, cards) {
  const tab = item.tab ?? tabOpened(view, item, cards);
  if (item.since < view.queueStart && !view.queueSeen.has(item.id)) return followAfterReload(view, item, tab, cards);
  const first = listOf(FIRST).find((entry) => entry.at === item.first);
  if (first) return followFirst(view, item, tab, first);
  return isSettled(item, tab, cards) ? { phase: PHASES.over } : null;
}

const FOLLOW = new Map([
  [PHASES.starting, (view, item, cards) => (item.kind === "wake" ? view.followWake(item, cards) : canTell(view) && { phase: PHASES.waiting, since: Date.now() })],
  [PHASES.opening, followOpening],
  [PHASES.opened, followOpened],
]);

const ENDED = new Set([PHASES.over, PHASES.returned]);
const isOver = (item, isTold) => ENDED.has(item.phase) && (!item.news || isTold || (item.phase === PHASES.over && Date.now() - item.since >= NEWS_KEEP_MS));

export const queueFollowMethods = {
  followQueued(item, cards, cx) {
    const isTold = Boolean(item.news) && this.queueNewsTold.get(item.id) === item.news;
    if (item.news && !isTold) this.tellQueued(item, cards);
    if (isOver(item, isTold)) { this.changeAlone(item, () => this.dropQueueItem(item.id), cx); return; }
    const change = FOLLOW.get(item.phase)?.(this, item, cards);
    if (change) this.changeAlone(item, () => this.changeQueued(item, change), cx);
    else if (isTold) this.changeAlone(item, () => this.queueTold({ queued: item.id, news: item.news }), cx);
  },

  async changeQueued(item, { answered, ...change }) {
    const isSaved = await this.setQueueItem(item.id, change);
    if (isSaved && answered) await writeAnswer(answered.name, { ok: true, text: answered.text });
  },

  changeAlone(item, edit, cx) {
    this.queueRuns.set(item.id, Date.now() + SETTLE_MS);
    cx.spawn(async () => { await edit(); this.queueRuns.delete(item.id); });
  },

  tellQueued(item, cards) {
    if (this.reportsWaiting.some((entry) => entry.queued === item.id) || !reportTarget(cards, { startedFrom: askerNow(cards, item.parent)?.id }, item.worldId)) return;
    this.reportsWaiting.push({ worldId: item.worldId, queued: item.id, parent: item.parent, text: item.news, news: item.news, until: Date.now() + REPORT_KEEP_MS });
  },

  queueTold({ queued, news }) {
    this.queueNewsTold.set(queued, news);
    return this.editQueue((doc) => ({ ...doc, items: doc.items.map((item) => (item.id === queued && item.news === news ? { ...item, news: null } : item)) }));
  },
};
