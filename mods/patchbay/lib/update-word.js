export function updateWord({ failed, asks }) {
  if (failed) return "update.lead.failed";
  return asks ? "update.lead.asks" : "update.lead.going";
}
