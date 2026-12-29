import { settings, shared, openOverlay } from "herdr";
import { focused } from "./now.js";
import { isDark } from "../lib/tokens.js";
import { projectOf } from "../lib/new-session.js";
import { TASKS_SIZE, GIT_REQ, GIT_CLOSED, LATE, newerAt, closeIfOpen } from "./shared.js";
import { reopenFor } from "./keys-open.js";

function gitProps(config, appearance, project, dir, file) {
  const props = { role: "git", lang: config?.language ?? "en", dark: isDark(config?.theme, appearance?.dark),
    density: config?.density, dir: dir ?? focused()?.cwd ?? project?.folder ?? null, project: project?.name ?? "" };
  if (file) props.file = file;
  return props;
}

export const gitStartMethods = {
  openGit(projectId = null, dir = null, file = null) {
    if (closeIfOpen(this, "gitId", GIT_CLOSED)) return;
    const project = projectOf(this.config, projectId);
    this.gitId = openOverlay({ mod: "patchbay", kind: "dialog", modal: false, frame: "none", ...TASKS_SIZE,
      props: gitProps(this.config, settings(), project, dir, file) });
  },
  gitRequestTick() {
    const req = shared(GIT_REQ);
    if (!newerAt(req, this.gitReqAt)) return;
    this.gitReqAt = req.at;
    if (Date.now() - req.at > LATE) return;
    if (req.file || req.dir) {
      if (!reopenFor(this, "gitId", GIT_CLOSED, req.file)) return;
      this.openGit(req.projectId ?? this.focusedProjectId(), req.dir, req.file);
      return;
    }
    this.openGit(req.projectId ?? this.focusedProjectId());
  },
};
