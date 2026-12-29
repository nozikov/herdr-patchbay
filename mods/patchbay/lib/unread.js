export const finishedUnread = (session) => session?.state === "done";

export function foldedDot(counts) {
  if (counts?.waiting > 0) return "wait";
  if (counts?.done > 0) return "unread";
  return null;
}
