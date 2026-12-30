import { isAbout, goesToSession } from "./owner-asks.js";

const isAsked = (asks, card) => asks.some((ask) => goesToSession(ask) && isAbout(ask, card));
const blockOf = ({ parked }) => (parked ? { parked: parked.at ?? true } : {});
const restsClosed = (card) => Boolean(card.closed && card.resumable);

function shared(card, times) {
  const { id, name, state, words } = card, { ownerAt = 0, ownChatAt = 0, turnAt = 0 } = times ?? {};
  return { id, ...(card.formerIds ? { formerIds: card.formerIds } : {}), name, address: card.address ?? null, state, words: words ?? null, since: card.since ?? 0,
    ...(card.talk ? { talk: true } : {}), ...(card.star ? { star: true } : {}), ...blockOf(card),
    ...(restsClosed(card) ? { asleep: true } : {}), ...(card.talkDoneAt ? { doneAt: card.talkDoneAt } : {}), ownChatAt, turnAt,
    ...(ownerAt > ownChatAt && ownerAt >= turnAt ? { answered: true } : {}) };
}

export function talksShare(cards, asks, timesOf) {
  const worlds = {};
  for (const card of cards ?? []) {
    const isGone = card.closed && !card.resumable;
    if (isGone || !(card.talk || isAsked(asks?.[card.worldId] ?? [], card))) continue;
    (worlds[card.worldId] ??= []).push(shared(card, timesOf(card.id)));
  }
  return worlds;
}

export const ownerWroteIn = (talks, ask) => (talks ?? []).find((talk) => talk.talk && isAbout(ask, talk))?.ownChatAt ?? 0;
