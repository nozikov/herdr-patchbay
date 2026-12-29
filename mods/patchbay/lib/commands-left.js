const ONLY_COMMANDS = /^\d+ (?:shell|monitor)s?(?:(?:,| and| ·) \d+ (?:shell|monitor)s?)* still running$/;

export function commandsLeft(msg) {
  if (typeof msg !== "string" || !ONLY_COMMANDS.test(msg)) return 0;
  return msg.match(/\d+/g).reduce((sum, n) => sum + Number(n), 0);
}
