import { ARCHIVE_COPIES, INDEX_MAX, NOTES_INDEX, WORLD_MAX, WORLD_NOTES } from "./notebook.js";

export const NOTEBOOK_READY = "NOTEBOOK READY";
export const SLATE_COMING = "A clean slate is coming: in a moment this conversation will be replaced by a new one, which knows only your notebook.";
export const SLATE_NOT_YET = "The clean slate has not started yet.";
const COUNT = "LC_ALL=en_US.UTF-8 wc -m";

const orderOf = (copies, move) => `${SLATE_COMING} In this turn do nothing but the notebook: start, close and message no session. ${copies}Run patchbay-state and put the notebook in order against it:
1. Closed work: into notes/archive/, out of ${NOTES_INDEX}.
2. Work put off: into the project's ideas with patchbay-idea --project <id>, then out of the notebook. A task the tracker has: keep its number, no idea. Approved but not begun: a next step, not an idea.
3. Open questions to the owner: with patchbay-ask only what holds up work now and is not listed yet, one question each, a session's with --session <address>; the rest into ${NOTES_INDEX} under "Ask later"; settled ones off with patchbay-ask --done <id>.
4. What stays true (projects, how they depend on each other, the owner's decisions with reasons and dates): into ${WORLD_NOTES}, at most ${WORLD_MAX} characters. Permissions and prohibitions: in the owner's words, with conditions and dates; in doubt, not allowed.
5. ${NOTES_INDEX}, at most ${INDEX_MAX} characters: every session at work for you, by name, with its goal and the path of its brief; what the owner allowed to merge and what is still not allowed; the messages you sent to other coordinators and what you wait for; the next steps, the nearest with their conditions. Details go to notes/<topic>.md.
Shorten by moving, never by dropping, and no more than the limits need; a rule keeps its condition and whom it concerns. Check both sizes with ${COUNT} and reread both files. Ask nothing in your answer. ${move}Only if all this is done, end the answer with a line that says exactly ${NOTEBOOK_READY}; else say what is missing, without it.`;

const COPIES = `Patchbay has saved full copies of ${NOTES_INDEX} and ${WORLD_NOTES} in ${ARCHIVE_COPIES}/. `;
const ANY_MEMORY = "If you have a memory folder of your own outside the notebook, read it too. ";
const memoryAt = (folder) => `If you have a memory of your own (${folder}), read its MEMORY.md and the files it names with your file tool, not the shell. `;
const moveOf = (memory) => `This is the first time your notebook is split. Until now everything was in ${NOTES_INDEX}: go through it from top to bottom and give every item a place from the list above; what you are not sure about goes to notes/archive/, not away. ${memory}Copy into ${WORLD_NOTES} what is still true there and not in the notebook. Do not change or delete the files of that folder: you will not use it any more. `;

export const CLEAN_SLATE_NOTE = orderOf(COPIES, "");
export const cleanSlateMove = (folder = null) => orderOf(COPIES, moveOf(folder ? memoryAt(folder) : ANY_MEMORY));
const openQuestionLine = (question) => (question ? ` The owner has read this question of yours and has not answered it: «${question}»` : "");
export const cleanSlateNote = (question, isMove = false, memoryFolder = null) => `${isMove ? cleanSlateMove(memoryFolder) : CLEAN_SLATE_NOTE}${openQuestionLine(question)}`;

const faultLine = ({ file, chars, max }) => (chars === 0 ? `- ${file} is empty or missing.` : `- ${file} has ${chars} characters; at most ${max}.`);
export function cleanSlateAgain(faults, isReadySaid) {
  const found = [...faults.map(faultLine), ...(isReadySaid ? [] : [`- Your answer did not end with the line ${NOTEBOOK_READY}.`])];
  return `${SLATE_NOT_YET} Patchbay checked the notebook:
${found.join("\n")}
Put this right by moving, not by dropping: closed work to notes/archive/, work put off to patchbay-idea --project <id>, details to notes/<topic>.md. Then end the answer with a line that says exactly ${NOTEBOOK_READY}.`;
}

export const SLATE_BEGAN = "This is a new conversation after a clean slate.";
export const CLEAN_SLATE_FIRST = `${SLATE_BEGAN} Read ${WORLD_NOTES} and ${NOTES_INDEX}, run patchbay-state, and continue from the next steps in the notebook. Tell the owner in at most three lines where things stand. The questions patchbay-state shows as waiting for the owner stand on the owner's list: do not repeat them and do not ask them again. If the notebook has questions under "Unanswered questions" that are not on the list, put them there with patchbay-ask and remove the heading; if there are none, ask nothing. Do nothing that waits for one of those answers.`;
export const ROLE_UPDATED = "Patchbay has updated your role (AGENTS.md) since the previous conversation: go by it wherever the notebook describes your commands or the way you work differently. The owner's decisions in the notebook stay in force.";
const unnamedLine = (names) => `Sessions you started that are live and that the notebook does not name: ${names.map((name) => `"${name}"`).join(", ")}. Look at them in patchbay-state and add the ones that still matter.`;
export const cleanSlateFirst = (question, roleChanged = false, unnamed = []) => [CLEAN_SLATE_FIRST, roleChanged ? ROLE_UPDATED : "",
  unnamed.length ? unnamedLine(unnamed) : "",
  question ? `The last question before the clean slate, still not answered: «${question}»` : ""].filter(Boolean).join(" ");
