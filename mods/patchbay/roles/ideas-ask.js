import { shared } from "herdr";
import { addIdea, cleanRequest, parseIdeas, sameIdea } from "../lib/ideas.js";
import { askerOf, noProjectError, projectInWorld } from "../lib/state-summary.js";
import { ideaAlreadyThere, ideaSaved, IDEA_NOT_WRITTEN, IDEA_WITHOUT_TITLE } from "../lib/idea-words.js";
import { staleBoot } from "../lib/jump.js";
import { newIdeaId, saveIdeas } from "../io.js";
import { ideaAuthor, requestParent } from "./ideas-inbox.js";
import { NOT_LISTED } from "./agent-asks.js";
import { SESSIONS_BOARD } from "./shared.js";

const refused = (error) => ({ ok: false, error });

function wantedIdea(view, ask) {
  const board = shared(SESSIONS_BOARD);
  if (!view.config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const who = askerOf(view.config, board.cards, ask);
  if (who.error) return who;
  const world = view.config.worlds.find((w) => w.id === who.worldId), wanted = ask.args?.project;
  const project = projectInWorld(world, wanted);
  if (!project) return { error: noProjectError(world, wanted) };
  const idea = cleanRequest({ title: ask.args?.title, body: ask.args?.body, projectId: project.id, session: who.card?.id });
  return idea ? { idea, project } : { error: IDEA_WITHOUT_TITLE };
}

export const ideasAskMethods = {
  async ideaAnswer(ask) {
    const { idea, project, error } = wantedIdea(this, ask);
    if (error) return refused(error);
    const { config } = this, { terminal, cwd } = ask;
    let isThere = false;
    const saved = await saveIdeas((doc) => {
      isThere = sameIdea(doc, idea);
      return isThere ? doc : addIdea(doc, idea, { config, id: newIdeaId(), now: Date.now(), parent: requestParent(terminal), by: ideaAuthor(config, { terminal, cwd }) });
    }).catch(() => ({ ok: false }));
    if (!saved.ok) return refused(IDEA_NOT_WRITTEN);
    if (isThere) return { ok: true, text: ideaAlreadyThere(project, idea.title) };
    this.publishIdeas(parseIdeas(saved.text ?? "").ideas.length);
    return { ok: true, text: ideaSaved(project, idea.title) };
  },
};
