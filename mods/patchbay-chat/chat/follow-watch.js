const FOLLOW_DEAD_MS = 40000;
const READ_DEAD_MS = 90000, ACT_DEAD_MS = 180000;
const FLAGS = new Map([["loadingEarlier", READ_DEAD_MS], ["loadingLater", READ_DEAD_MS], ["readingTexts", READ_DEAD_MS], ["dReading", READ_DEAD_MS],
  ["ansReading", READ_DEAD_MS], ["thumbing", READ_DEAD_MS], ["building", READ_DEAD_MS], ["ansBusy", ACT_DEAD_MS], ["stopping", ACT_DEAD_MS]]);

async function followAgain(chat, cx) {
  if (chat.tail.path && chat.conv) await chat.rebuild(cx);
  await chat.follow(cx);
}

function releaseFlags(chat, now, cx) {
  const since = (chat.flagsSince ??= new Map());
  for (const [flag, deadMs] of FLAGS) {
    if (!chat[flag]) { since.delete(flag); continue; }
    if (!since.has(flag)) since.set(flag, now);
    if (now - since.get(flag) < deadMs) continue;
    since.delete(flag);
    chat[flag] = false;
    if (flag === "building" && chat.tail.path) cx.spawn((cx) => chat.rebuild(cx));
    cx.notify();
  }
}

export const followWatchMethods = {
  followAlive(napMs = 0) {
    this.followDue = Date.now() + napMs + FOLLOW_DEAD_MS;
  },

  watchFollow(cx) {
    const now = Date.now();
    releaseFlags(this, now, cx);
    if (this.followDue === undefined || now < this.followDue) return;
    this.followTurn++;
    this.followAlive();
    this.building = false;
    cx.spawn((cx) => followAgain(this, cx));
  },
};
