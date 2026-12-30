import { shared, setShared } from "herdr";
import { machines, run, spaces, terminals } from "./now.js";
import { NEWS_KEEP_MS, PHASES, bornTab, openedTab } from "../lib/start-queue.js";
import { startedNews } from "../lib/queue-texts.js";
import { START_CLAIM_MS } from "../lib/coordinator-start.js";
import { REPORT_KEEP_MS, reportTarget } from "../lib/coordinator-report.js";
import { tabOfTerm } from "../lib/term-place.js";
import { FIRST } from "../lib/first-message.js";
import { pushPending } from "./new-create.js";
import { allTabs } from "./start-queue.js";
import { hearsAnswer } from "./queue-start.js";
import { writeAnswer } from "../io.js";
import { PENDING } from "./shared.js";

const SETTLE_MS = 15000;
const AT_WORK = new Set(["working", "waiting", "done"]);

function coreIsReady() {
  const here = machines().find((machine) => machine.name === null);
  return !here || here.layout === "ready";
}

function canTell(view) {
  if (!coreIsReady()) view.queueSlowAt = Date.now();
  return Date.now() - Math.max(view.queueStart, view.queueSlowAt ?? 0) >= SETTLE_MS;
}

const listOf = (key) => (Array.isArray(shared(key)) ? shared(key) : []);
const bornHere = (item, cards) => cards.find((card) => !card.closed && card.address && card.startedBy === item.worldId && card.projectId === item.projectId && card.name === item.name);

function handOver(item, tab, cards) {
  const { text, cwd, record } = item.opening;
  const isOurs = (entry) => (entry.tab ? entry.tab === tab : entry.name === item.name && entry.startedBy === item.worldId);
  const isKnown = cards.some((card) => card.tab === tab && card.startedBy);
  if (!isKnown && !listOf(PENDING).some(isOurs)) pushPending({ at: Date.now(), cwd, ...record, startedBy: item.worldId, startedFrom: item.parent.id, tab });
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

function followOpening(view, item, cards) {
  if (!canTell(view)) return null;
  const tab = tabOpened(view, item, cards);
  if (!tab) return { phase: PHASES.waiting, since: Date.now(), opening: null };
  view.queueSeen.add(item.id);
  const news = startedNews(item, terminals().find((term) => !term.parent && tabOfTerm(term) === tab)?.address), heard = hearsAnswer(item);
  return { phase: PHASES.opened, tab, first: handOver(item, tab, cards), ask: null, news: heard ? null : news, answered: heard ? { name: item.ask.name, text: news } : null };
}

function isSettled(item, tab, cards) {
  if (tab && coreIsReady() && !allTabs().some((x) => x.id === tab)) return true;
  const card = cards.find((x) => x.tab === tab && !x.closed);
  return AT_WORK.has(card?.state) || Date.now() - item.since >= START_CLAIM_MS;
}

function followOpened(view, item, cards) {
  const tab = item.tab ?? tabOpened(view, item, cards);
  if (item.since < view.queueStart && !view.queueSeen.has(item.id)) {
    if (!canTell(view)) return null;
    view.queueSeen.add(item.id);
    if (tab && allTabs().some((x) => x.id === tab)) return { tab, first: handOver(item, tab, cards) };
  }
  if (listOf(FIRST).some((entry) => entry.at === item.first)) return null;
  return isSettled(item, tab, cards) ? { phase: PHASES.over } : null;
}

const FOLLOW = new Map([
  [PHASES.starting, (view, item, cards) => (item.kind === "wake" ? view.followWake(item, cards) : canTell(view) && { phase: PHASES.waiting, since: Date.now() })],
  [PHASES.opening, followOpening],
  [PHASES.opened, followOpened],
]);

const ENDED = new Set([PHASES.over, PHASES.returned]);
const isOver = (item) => ENDED.has(item.phase) && (!item.news || (item.phase === PHASES.over && Date.now() - item.since >= NEWS_KEEP_MS));

export const queueFollowMethods = {
  followQueued(item, cards, cx) {
    if (item.news) this.tellQueued(item, cards);
    if (isOver(item)) { this.changeAlone(item, () => this.dropQueueItem(item.id), cx); return; }
    const change = FOLLOW.get(item.phase)?.(this, item, cards);
    if (change) this.changeAlone(item, () => this.changeQueued(item, change), cx);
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
    if (this.reportsWaiting.some((entry) => entry.queued === item.id) || !reportTarget(cards, { startedFrom: item.parent.id }, item.worldId)) return;
    this.reportsWaiting.push({ worldId: item.worldId, queued: item.id, parentId: item.parent.id, text: item.news, news: item.news, until: Date.now() + REPORT_KEEP_MS });
  },

  queueTold({ queued, news }) {
    return this.editQueue((doc) => ({ ...doc, items: doc.items.map((item) => (item.id === queued && item.news === news ? { ...item, news: null } : item)) }));
  },
};
