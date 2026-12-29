import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { state, reset } from "./stubs/ui.mjs";
import { plain } from "./calls-kit.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { trackers } = await import("../ui/settings-trackers.js");
const HOME = "/Users/me";
const raw = (tr) => `${JSON.stringify({ language: "en", trackers: tr }, null, 2)}\n`;
const BOTH = { jira: { url: "https://jira.example" }, gitlab: { url: "https://gitlab.example" }, reviewRepos: ["gitlab:grp/proj", "github:acme/*"], freshDays: 14, refresh: 15 };
const RAW = raw(BOTH);
const SNAP = { sources: { jira: { connected: true }, gitlab: { connected: true, error: "HTTP 500" }, github: { connected: true } } };
const COLD = { sources: { jira: { connected: false }, gitlab: { connected: false }, github: { connected: false } } };
const HAS = { jira: true, gitlab: true };
const fakeToken = (name) => `tok-${name}`;
const SCENES = {
  plain: { raw: RAW }, "plain-ru": { raw: RAW, lang: "ru", drawnOnly: true }, none: { raw: raw(undefined), has: {} },
  checking: { raw: RAW, has: HAS }, known: { raw: RAW, has: HAS, tasks: SNAP }, "known-cold": { raw: RAW, has: HAS, tasks: COLD },
  "known-nourl": { raw: raw({ jira: {}, gitlab: {} }), has: HAS, tasks: SNAP },
  "jira-no-token": { raw: raw({ jira: { url: "https://jira.example" } }), has: { jira: false }, tasks: { sources: { jira: { connected: true } } } },
  "token-jira": { raw: RAW, has: HAS, pre: ["pb-tr-jira-token"], values: { token: fakeToken("jira") } },
  "token-gitlab": { raw: RAW, has: HAS, pre: ["pb-tr-gitlab-token"], values: { token: fakeToken("gitlab") } },
  "token-bad": { raw: RAW, has: HAS, pre: ["pb-tr-jira-token"], values: { token: fakeToken("bad") }, save: { ok: false, error: "bad-token" } },
  "token-keychain": { raw: RAW, has: HAS, pre: ["pb-tr-gitlab-token"], values: { token: fakeToken("kc") }, save: { ok: false, error: "keychain" } },
  "token-throws": { raw: RAW, has: HAS, pre: ["pb-tr-jira-token"], values: { token: fakeToken("throw") }, save: "throw" },
  "token-ru": { raw: RAW, lang: "ru", has: HAS, pre: ["pb-tr-jira-token"], drawnOnly: true },
  "token-saving": { raw: RAW, has: HAS, pre: ["pb-tr-jira-token"], values: { token: fakeToken("busy") }, state: { saving: true } },
  "addr-errors": { raw: RAW, has: HAS, err: { jiraUrl: "settings.trackers.err.address", gitlabUrl: "settings.trackers.err.token" } },
  "addr-typed": { raw: RAW, has: HAS, values: { jiraUrl: "http://localhost:8080", gitlabUrl: "https://other.example" } },
  "addr-bad": { raw: RAW, has: HAS, values: { jiraUrl: "ftp://nope", gitlabUrl: "" } },
  "addr-same": { raw: RAW, has: HAS, values: { jiraUrl: "https://jira.example ", gitlabUrl: "https://gitlab.example" } },
  "addr-new": { raw: raw({}), has: {}, values: { jiraUrl: "https://new.example" } },
  "repo-add": { raw: RAW, has: HAS, state: { adding: true }, values: { repo: "github:me/x" } },
  "repo-dup": { raw: RAW, has: HAS, state: { adding: true }, values: { repo: "gitlab:grp/proj" } },
  "repo-bad": { raw: RAW, has: HAS, state: { adding: true }, values: { repo: "nonsense" }, err: { repo: "settings.trackers.err.repo" } },
  "repo-empty": { raw: RAW, has: HAS, state: { adding: true }, values: { repo: "  " } },
  "repo-none": { raw: raw({ reviewRepos: [], freshDays: 30, refresh: 0 }), has: {} },
  "token-first": { raw: RAW, has: {}, pre: ["pb-tr-jira-token"], values: { token: fakeToken("first") } },
};
const EVENTS = ["submit", "blur", "focus"];
const short = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const hash = (calls) => createHash("sha256").update(JSON.stringify(calls.map((c) => c.map(plain)))).digest("hex");

const tokenCheckAnswered = () => new Promise((r) => setImmediate(r));

async function page(sc) {
  const log = [];
  let tasks = [];
  const cx = { stopped: 0, stop_propagation() { cx.stopped++; }, notify() { log.push(["notify"]); }, spawn(f) { const p = f(cx); tasks.push(p); return p; } };
  const lang = sc.lang ?? "en";
  const text = sc.raw ?? RAW;
  const ctx = { tk: tokens(true), t: (k, p) => t(lang, k, p), raw: text, config: parseConfig(text, HOME), props: {}, state: {}, home: HOME,
    save: (edit) => {
      try {
        const next = edit(ctx.raw);
        log.push(["save", short(next), next.length]);
        ctx.raw = next; ctx.config = parseConfig(next, HOME);
        return Promise.resolve({ ok: true, changed: true });
      } catch (e) { log.push(["save-error", e.message]); return Promise.resolve({ ok: false, error: e.message }); }
    },
    tokens: { has: async (a) => (sc.has ?? HAS)[a] === true,
      save: async (a, tok) => { log.push(["tokens.save", a, tok]); if (sc.save === "throw") throw new Error("boom"); return sc.save ?? { ok: true }; } },
    tasksState: () => sc.tasks ?? null, askRefresh: () => log.push(["askRefresh"]) };
  const settle = async () => { while (tasks.length) { const n = tasks; tasks = []; await Promise.all(n); await new Promise((r) => setImmediate(r)); } };
  trackers.init(ctx, cx);
  await tokenCheckAnswered();
  const draw = () => { reset(); return trackers.render(ctx); };
  const fields = () => Object.fromEntries(Object.entries(ctx.state.inputs).map(([k, v]) => [k, v.value()]));
  const after = () => [JSON.stringify(log), short(JSON.stringify([ctx.state, fields()], (k, v) => (k === "inputs" || k === "act" ? undefined : v)))];
  draw();
  for (const id of sc.pre ?? []) { draw(); state.clicks[id]({}, cx); await settle(); }
  draw();
  Object.assign(ctx.state, sc.state);
  for (const [k, v] of Object.entries(sc.err ?? {})) ctx.state.err[k] = v;
  for (const [k, v] of Object.entries(sc.values ?? {})) { ctx.state.inputs[k].set_value(v); if (k.endsWith("Url")) ctx.state.focus[k] = true; }
  draw();
  return { ctx, cx, log, draw, settle, after };
}

async function scene(sc) {
  const p = await page(sc);
  const out = { calls: hash(state.calls), count: state.calls.length, ids: state.ids.slice(), texts: state.texts.slice(), svgs: state.svgs.slice(), handlers: [] };
  const clicks = Object.keys(state.clicks);
  const fresh = async (name, run) => {
    const q = await page(sc);
    q.log.length = 0;
    const tok = q.ctx.state.inputs.token;
    let threw = null;
    try { run(q); await q.settle(); } catch (e) { threw = e.message; }
    const field = tok ? [tok.value(), tok.released, tok.masked] : null;
    const state1 = q.after();
    q.log.length = 0;
    q.draw();
    out.handlers.push([name, ...state1, field, hash(state.calls), q.cx.stopped, threw]);
  };
  if (sc.drawnOnly) return out;
  for (const id of clicks) await fresh(`click ${id}`, (q) => { state.clicks[id]({}, q.cx); });
  for (const k of Object.keys(p.ctx.state.inputs)) for (const ev of EVENTS) await fresh(`${k} ${ev}`, (q) => q.ctx.state.inputs[k].fire(ev, q.cx));
  return out;
}

export async function snapshot() {
  const out = {};
  for (const [name, sc] of Object.entries(SCENES)) out[name] = await scene(sc);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(await snapshot(), null, 1)}\n`);
