import * as T from "../lib/trackers.js";
import * as J from "../lib/epic-jira.js";
import { str } from "../lib/tracker-base.js";
import { parseEpicRef } from "../lib/epic-ref.js";
import { githubEpicRequest, parseGithubEpic, githubEpicsRequest, parseGithubEpics } from "../lib/epic-github.js";
import { readToken } from "./keychain.js";
import { SOURCE_CUT_MS, SourceError, cutAfter, getJson, runGh } from "./trackers.js";

const NOT_CONNECTED = "not connected";
const NOT_FOUND = "not found";
const NO_EPIC_LINK_FIELD = "no Epic Link field";
const FAILED = "failed";

const once = (make) => {
  let started = null;
  return () => (started ??= make());
};

export function jiraSession(cfg) {
  const token = once(async () => (cfg?.url ? readToken("jira") : null));
  const get = async (url) => {
    const t = await token();
    return getJson(url, T.jiraRequest(cfg).headers(t), t);
  };
  const me = once(() => get(J.jiraMyselfUrl(cfg)).then((json) => str(json?.name), () => ""));
  const fields = once(() => get(J.jiraFieldsUrl(cfg)));
  const epicField = once(() => fields().then(J.epicLinkField, () => null));
  return { cfg, token, get, me, fields, epicField };
}

const errorText = (e) => (e instanceof SourceError ? e.message : FAILED);
const blank = (ref) => ({ ref: ref.ref, source: ref.source, key: ref.key, title: "", url: "", items: [] });
const storyKeys = (json) => (Array.isArray(json?.issues) ? json.issues : []).map((i) => str(i?.key)).filter(Boolean);

async function githubEpic(ref) {
  const r = await runGh(githubEpicRequest(ref));
  if (r.fail) throw new SourceError(r.fail.error);
  if (!r.json?.data?.repository?.issue) throw new SourceError(NOT_FOUND);
  return parseGithubEpic(r.json, ref);
}

async function jiraEpic(ref, jira) {
  if (!(await jira.token())) throw new SourceError(NOT_CONNECTED);
  const urls = J.jiraEpicUrls(jira.cfg, ref.key, await jira.epicField());
  const [epic, stories, me] = await Promise.all([jira.get(urls.epic), jira.get(urls.stories), jira.me()]);
  const subtasksUrl = J.jiraSubtasksUrl(jira.cfg, storyKeys(stories));
  const subtasks = subtasksUrl ? await jira.get(subtasksUrl) : null;
  return J.parseJiraEpic({ epic, stories, subtasks }, { key: ref.key, baseUrl: jira.cfg.url, me });
}

export const needSleep = (name, sleep) => {
  if (typeof sleep !== "function") throw new TypeError(`${name} needs sleep(ms): without it nothing bounds a stuck request`);
};

export async function fetchEpics(config, { now = Date.now(), sleep, prev = {} } = {}) {
  needSleep("fetchEpics", sleep);
  const tr = config?.trackers ?? {};
  const refs = (Array.isArray(tr.epics) ? tr.epics : []).map((r) => parseEpicRef(r)).filter(Boolean);
  const jira = jiraSession(tr.jira);
  const read = (ref) => (ref.source === "github" ? githubEpic(ref) : jiraEpic(ref, jira));
  const epics = await Promise.all(refs.map(async (ref) => {
    try { return { ...(await cutAfter(read(ref), SOURCE_CUT_MS, sleep)), at: now, error: null }; } catch (e) {
      return { ...(prev?.[ref.ref] ?? blank(ref)), at: now, error: errorText(e) };
    }
  }));
  return Object.fromEntries(epics.map((e) => [e.ref, e]));
}

async function githubList() {
  const r = await runGh(githubEpicsRequest());
  if (r.fail) return { items: [], error: r.fail.connected ? r.fail.error : null };
  return { items: parseGithubEpics(r.json), error: null };
}

async function jiraList(jira) {
  if (!(await jira.token())) return { items: [], error: null };
  const fieldId = J.epicLinkField(await jira.fields());
  if (!fieldId) throw new SourceError(NO_EPIC_LINK_FIELD);
  const keys = J.epicKeysOf(await jira.get(J.jiraMyEpicsUrl(jira.cfg, fieldId)), fieldId);
  const url = J.jiraEpicTitlesUrl(jira.cfg, keys);
  return { items: url ? J.parseJiraEpics(await jira.get(url), jira.cfg.url) : [], error: null };
}

export async function fetchEpicList(config, { sleep } = {}) {
  needSleep("fetchEpicList", sleep);
  const jira = jiraSession(config?.trackers?.jira);
  const cut = async (run) => {
    try { return await cutAfter(run(), SOURCE_CUT_MS, sleep); } catch (e) { return { items: [], error: errorText(e) }; }
  };
  const parts = await Promise.all([cut(githubList), cut(() => jiraList(jira))]);
  return { items: T.dedupe(parts.flatMap((p) => p.items), (i) => i.ref), error: parts.map((p) => p.error).find(Boolean) ?? null };
}
