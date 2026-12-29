import * as GL from "../lib/trackers-gitlab.js";
import * as D from "../lib/task-detail.js";
import { readToken } from "./keychain.js";
import { SourceError, cutAfter, getJson, runGh } from "./trackers.js";
import { jiraSession, needSleep } from "./epics.js";

export const DETAIL_CUT_MS = 15000;

const NOT_CONNECTED = "not connected";
const NOT_FOUND = "not found";
const FAILED = "failed";

const missing = () => { throw new SourceError(NOT_FOUND); };
const errorText = (e) => (e instanceof SourceError ? e.message : FAILED);
const failed = (error) => ({ body: "", comments: [], status: "", updatedAt: 0, error });

async function githubDetail(target) {
  const request = D.githubDetailRequest(target) ?? missing();
  const r = await runGh(request);
  if (r.fail) throw new SourceError(r.fail.error);
  return D.parseGithubDetail(r.json) ?? missing();
}

async function jiraDetail(target, config) {
  const jira = jiraSession(config?.trackers?.jira);
  const url = D.jiraDetailUrl(jira.cfg, target.key) ?? missing();
  if (!(await jira.token())) throw new SourceError(NOT_CONNECTED);
  return D.parseJiraDetail(await jira.get(url)) ?? missing();
}

async function gitlabDetail(target, config) {
  const cfg = config?.trackers?.gitlab;
  const token = cfg?.url ? await readToken("gitlab") : null;
  if (!token) throw new SourceError(NOT_CONNECTED);
  const headers = GL.gitlabHeaders(token);
  const [mr, notes] = await Promise.all([
    getJson(GL.gitlabMrUrl(cfg, target.repo, target.n), headers, token),
    getJson(GL.gitlabNotesUrl(cfg, target.repo, target.n), headers, token).catch(() => []),
  ]);
  return D.parseGitlabDetail({ mr, notes }) ?? missing();
}

const readers = { github: githubDetail, jira: jiraDetail, gitlab: gitlabDetail };

export async function fetchTaskDetail(target, { config, sleep } = {}) {
  needSleep("fetchTaskDetail", sleep);
  try {
    const read = readers[target?.source] ?? missing;
    return { ...(await cutAfter(read(target, config), DETAIL_CUT_MS, sleep)), error: null };
  } catch (e) {
    return failed(errorText(e));
  }
}
