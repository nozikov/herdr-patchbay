const nameOf = (project) => project.name || project.id;

export const IDEA_WITHOUT_TITLE = "The idea has no title.";
export const IDEA_NOT_WRITTEN = "The idea is not saved: Patchbay could not write its file. Try again.";
export const ideaSaved = (project, title) => `saved to the ideas of "${nameOf(project)}": ${title}`;
export const ideaAlreadyThere = (project, title) => `already saved in the ideas of "${nameOf(project)}": ${title}`;
