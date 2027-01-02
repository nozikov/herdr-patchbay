import { NoAnswer, whileWaiting } from "./wait.js";

const HERDR_LATE_MS = 5000;
const EXEC_DEFAULT_MS = 30000;
const FILES_MS = 10000;

const nameOf = (command, args) => (command === "git" ? `git ${args.find((arg, i) => i > 1 && !arg.startsWith("-")) ?? ""}`.trim() : command);

export function limitedHost(host, { onNap = () => {}, isGivenUp = () => false } = {}) {
  const limited = async (what, answer, forMs, mine = {}) => {
    try {
      return await whileWaiting(answer, { sleep: host.sleep, forMs, isGivenUp, onNap: () => { onNap(); mine.onNap?.(); } });
    } catch (error) {
      if (!isGivenUp()) host.report?.({ what, why: String(error?.message ?? error), isLost: error instanceof NoAnswer });
      throw error;
    }
  };
  return {
    ...host,
    exec: async (command, args, options, mine) => limited(mine?.what ?? nameOf(command, args), host.exec(command, args, options), (options?.timeout ?? EXEC_DEFAULT_MS) + HERDR_LATE_MS, mine),
    names: async () => limited("config.json", host.names(), FILES_MS),
    sources: async () => limited("sessions.json", host.sources(), FILES_MS),
  };
}
