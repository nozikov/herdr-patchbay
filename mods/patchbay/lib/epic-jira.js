import { trackerPriority } from "./priority.js";
import { base, isObj, str, time } from "./tracker-base.js";

const API = "/rest/api/2";
const BLOCKED_BY = "is blocked by";
const STORY_FIELDS = "summary,status,issuetype,assignee,updated,issuelinks,priority";
const EPIC_LINK = "Epic Link";
const EPIC_LINK_TYPE = "com.pyxis.greenhopper.jira:gh-epic-link";
const CUSTOM_FIELD = /^customfield_(\d+)$/;

const api = (cfg, path) => `${base(cfg?.url)}${API}/${path}`;
const search = (cfg, jql, fields, max) => api(cfg, `search?jql=${encodeURIComponent(jql)}&fields=${fields}&maxResults=${max}`);
const issues = (json) => (Array.isArray(json?.issues) ? json.issues.filter((i) => isObj(i) && str(i.key)) : []);
const fieldsOf = (issue) => (isObj(issue?.fields) ? issue.fields : {});

export const jiraFieldsUrl = (cfg) => api(cfg, "field");
export const jiraMyselfUrl = (cfg) => api(cfg, "myself");

export function epicLinkField(json) {
  const fields = (Array.isArray(json) ? json : []).filter((f) => isObj(f) && str(f.id));
  const field = fields.find((f) => f.schema?.custom === EPIC_LINK_TYPE) ?? fields.find((f) => f.name === EPIC_LINK);
  return field ? field.id : null;
}

function epicLinkJql(fieldId) {
  const custom = CUSTOM_FIELD.exec(str(fieldId));
  return custom ? `cf[${custom[1]}]` : `"${EPIC_LINK}"`;
}

export const jiraEpicUrls = (cfg, key, fieldId) => ({
  epic: api(cfg, `issue/${encodeURIComponent(key)}?fields=summary,status`),
  stories: search(cfg, `${epicLinkJql(fieldId)}=${key}`, STORY_FIELDS, 100),
});

export const jiraSubtasksUrl = (cfg, storyKeys) =>
  storyKeys.length ? search(cfg, `parent in (${storyKeys.join(",")})`, `${STORY_FIELDS},parent`, 200) : null;

export const jiraMyEpicsUrl = (cfg, fieldId) =>
  search(cfg, `assignee=currentUser() AND resolution=Unresolved AND ${epicLinkJql(fieldId)} is not EMPTY`, fieldId, 100);

export const jiraEpicTitlesUrl = (cfg, keys) => (keys.length ? search(cfg, `key in (${keys.join(",")})`, "summary", 100) : null);

const isDone = (status) => status?.statusCategory?.key === "done";

function depsOf(fields) {
  const links = Array.isArray(fields.issuelinks) ? fields.issuelinks : [];
  return links
    .filter((l) => isObj(l) && l.type?.inward === BLOCKED_BY && isObj(l.inwardIssue) && str(l.inwardIssue.key))
    .map((l) => ({ key: l.inwardIssue.key, done: isDone(fieldsOf(l.inwardIssue).status) }));
}

function assigneeOf(fields, me) {
  const login = str(fields.assignee?.name);
  if (!login) return null;
  return { name: str(fields.assignee?.displayName) || login, me: Boolean(me) && login === me };
}

const itemOf = (issue, parent, { baseUrl, me }) => {
  const f = fieldsOf(issue);
  return {
    key: issue.key, repo: null, title: str(f.summary), url: `${base(baseUrl)}/browse/${issue.key}`, done: isDone(f.status),
    status: str(f.status?.name), type: str(f.issuetype?.name), parent, assignee: assigneeOf(f, me), deps: depsOf(f),
    updatedAt: time(f.updated) ?? 0, ...trackerPriority(f.priority),
  };
};

export function parseJiraEpic({ epic, stories, subtasks }, opts) {
  const { key, baseUrl } = opts;
  const own = issues(stories);
  const items = own.map((i) => itemOf(i, null, opts));
  for (const s of issues(subtasks)) {
    const parent = str(fieldsOf(s).parent?.key);
    if (parent) items.push(itemOf(s, parent, opts));
  }
  return {
    ref: `jira:${key}`, source: "jira", key, title: str(fieldsOf(epic).summary), url: `${base(baseUrl)}/browse/${key}`, items,
  };
}

export function epicKeysOf(json, fieldId) {
  const keys = issues(json).map((i) => str(fieldsOf(i)[fieldId])).filter(Boolean);
  return [...new Set(keys)];
}

export const parseJiraEpics = (json, baseUrl) =>
  issues(json).map((i) => ({ ref: `jira:${i.key}`, key: i.key, title: str(fieldsOf(i).summary), url: `${base(baseUrl)}/browse/${i.key}` }));
