export const PATCHBAY_MARK = "[Patchbay]";
export const START_TAIL = "\n---\nYou were started by ";
export const NO_WAIT = "Do not wait for an answer.";
const HOW_TO_REPORT = 'patchbay-report --done "<text>" when the work is finished, patchbay-report --stuck "<text>" when something blocks you. The first line of the text is for the owner: one plain sentence in the language the owner writes in, saying what works now or what is in the way, with no hashes, branches or paths. Details go below it, at most five short lines.';
const reportTail = (starter, decider) => `\n${START_TAIL}${starter}. When you finish, or get stuck on something only ${decider} or the owner can decide, tell it: ${HOW_TO_REPORT} ${NO_WAIT}`;

export const REPORT_TAIL = reportTail('the coordinator of the world "{world}"', "the coordinator");

const TALK_TAIL = `\n${START_TAIL}the coordinator of the world "{world}" as a topic: talk this matter over with the owner until it is decided. The owner may never open this chat, so never ask here and never with your own question dialog. Ask with patchbay-ask "<question>" --why "<what the owner must know to decide, in a few plain sentences>" --option "<ready answer>" --option "<another>": one question at a time, clear without this chat, in the language the owner writes in, the answer you would choose first; then end your turn. The answer comes as a message that begins with [Owner's answer to <id>]: these are the owner's own words. When the owner writes to you here instead, the question leaves the list by itself; put it again if it is still open. When the matter is decided, or you are stuck on something the owner cannot settle, tell the coordinator: ${HOW_TO_REPORT} For a decision that line says what was decided. ${NO_WAIT}`;

function tailFor(worldName, parent) {
  if (parent?.talk) return TALK_TAIL.replace("{world}", () => worldName ?? "");
  if (parent && !parent.coordinator) return reportTail(`the session "${parent.name}" in the world "${worldName ?? ""}"`, "that session");
  return REPORT_TAIL.replace("{world}", () => worldName ?? "");
}

export function briefWithTail(brief, worldName, parent) {
  const tail = tailFor(worldName, parent);
  return `${String(brief ?? "").trim()}${tail}`;
}

export const TALK_COORDINATOR_ERROR = "Only a world's coordinator can start a topic (--talk). Start an ordinary session, or ask the owner in your own tab.";
export const START_NAME_ERROR = "A session needs a name.";
export const START_BRIEF_ERROR = "The brief is empty.";
export const START_OFF_ERROR = "Starting sessions is off in Patchbay settings (Settings \u2192 Starting sessions). Propose the session to the owner instead: project, name and the brief.";
export const cannotStart = (reason) => `Cannot start: ${reason}`;
export const cannotMakeWorktree = (reason) => `Cannot make the worktree: ${reason}`;

export const REPORT_SESSION_ERROR = "Only a Patchbay session can report, and this terminal is not one.";
export const REPORT_OWNER_LEADS = "The owner leads this session: the report was not sent to the coordinator, and nothing needs to be. Tell the owner here instead, and do not send it again.";
export const REPORT_COORDINATOR_ERROR = "This is a coordinator; tell the owner instead.";
export const noReportCoordinator = (world) => `No live coordinator in world "${world}"; nothing was delivered.`;
export const reportRecipient = (target, world, held = false) => (held || target?.coordinates != null || target?.program?.coordinator === true
  ? `the coordinator of "${world}"` : `the session "${target?.name ?? ""}"`);
export const reportDelivered = (to) => `Delivered to ${to}.`;
export const reportQueued = (to) => `Your report will reach ${to} within ten minutes; you do not need to wait.`;
export const reportHeld = (to) => `${to[0].toUpperCase()}${to.slice(1)} is starting a new conversation or a new version of its program; your report will reach it right after that, you do not need to wait.`;
export const reportAfterTurn = (to) => `${to[0].toUpperCase()}${to.slice(1)} is in the middle of a turn; your report will reach it when its turn ends, you do not need to wait.`;
export const reportAfterDraft = (to) => `The owner has unfinished text in the input box of ${to}; your report will reach it after that, you do not need to wait.`;
export const reportExpired = (worldId) => `patchbay: report for world "${worldId}" expired after ten minutes`;
const HEADING = /^(\[[^\n]*?\] )?/;
export const sentAgain = (text) => text.replace(HEADING, (heading) => `${heading}(Sent again: this may have reached you already.) `);
