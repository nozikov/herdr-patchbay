export const BOARD_SAID = 300;

export function shortSaid(said) {
  if (typeof said !== "string") return null;
  const points = [...said.replace(/\s+/g, " ").trim()];
  return points.length > BOARD_SAID ? `${points.slice(0, BOARD_SAID - 1).join("")}…` : points.join("");
}

const onlyIfAsleep = ({ asleep, ...card }) => (asleep ? { ...card, asleep } : card);
const withShortSaid = (card) => (typeof card.said === "string" ? { ...card, said: shortSaid(card.said) } : card);

function fullSaid(cards, id) {
  const card = id ? cards.find((c) => c.id === id) : null;
  return card?.said ? { id, said: card.said } : null;
}

export function boardShare(cards, ask) {
  return { cards: cards.map(withShortSaid).map(onlyIfAsleep), full: fullSaid(cards, ask?.id ?? null) };
}

export const saidShown = (card, full) => (full?.id === card.id && typeof full.said === "string" ? full.said : card.said);
