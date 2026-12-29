import { InputState } from "../dom-stub.mjs";
import { imp, both, text, tr, handlers, LANG, NOW } from "./kit.mjs";
import { CFG } from "./fixtures.mjs";
import { TASKS } from "./tasks.mjs";

const D = text("history");
const { historyView } = await imp("ui/history.js");
const { snippetOf } = await imp("lib/history.js");

const HOUR = 3600000;
const ago = (hours) => NOW - hours * HOUR;
const PROGRAMS = [
  { key: "claude", name: "Claude", icon: "icons/claude.svg" },
  { key: "codex", name: "Codex", icon: "icons/codex.svg" },
];
const PLACES = new Map(CFG.worlds.flatMap((w) => w.projects.map((p) => [p.id, { worldId: w.id, projectId: p.id, hue: w.hue, projectName: p.name }])));

const NOWHERE = { worldId: null, projectId: null, hue: null, projectName: null };
const rowOf = (r) => ({
  id: r.id, agent: r.agent, path: `/logs/${r.id}.jsonl`, title: r.title, at: ago(r.hours), cwd: D.preview.folder,
  ...(PLACES.get(r.project) ?? NOWHERE), task: r.task || null, count: r.count, hit: r.hitText ? snippetOf(r.hitText, [D.query]) : r.hit, lastWords: r.lastWords,
  live: r.live ?? null, outside: Boolean(r.outside),
});
const ROWS = D.rows.map(rowOf);
const turnOf = (x) => ({ who: x.who, at: ago(x.hours), text: x.text });

function previewOf(row, { gone = false, noFirst = false } = {}) {
  const P = D.preview;
  return { branch: P.branch, folder: P.folder, day: ago(P.dayHours), first: noFirst ? null : turnOf(P.first), last: P.last.map(turnOf),
    canResume: !gone && !row.live, live: row.live, outside: row.outside };
}

const byTitle = (rows, query) => rows.filter((r) => r.title.toLowerCase().includes(query.toLowerCase())).map((r) => ({ ...r, hit: null }));

function rowsFor(look) {
  const { query, scope, byName } = look;
  const project = PLACES.get(D.scope);
  const inScope = scope === "one" ? ROWS.filter((r) => r.projectId === project.projectId) : ROWS;
  if (byName) return byTitle(inScope, query);
  return query === D.missing || look.failedEmpty ? [] : inScope;
}

function modelOf(look) {
  const { query, scope, picked, gone, noFirst, copied = false, state = "idle", more = false } = look;
  const project = PLACES.get(D.scope);
  const rows = rowsFor(look);
  const row = rows.find((r) => r.id === picked) ?? null;
  const input = InputState.new({ placeholder: tr("history.placeholder") });
  if (query) input.set_value(query);
  return { lang: LANG, now: NOW, query, input, scope, project: { id: project.projectId, name: project.projectName },
    rows, picked: row?.id ?? null, preview: row ? { ...previewOf(row, { gone, noFirst }), copied } : null, state, more, scroll: null, programs: PROGRAMS };
}

const historyScene = (name, note, look) => both(name, TASKS, (tk) => {
  const m = modelOf(look);
  return { about: D.about, note, build: () => historyView(m, tk, tr, handlers()) };
});
historyScene("history_found", D.note.found, { query: D.query, scope: "all", picked: "h1" });
historyScene("history_recent", D.note.recent, { query: "", scope: "one", picked: "h1" });
historyScene("history_more", D.note.more, { query: D.query, scope: "all", picked: "h1", more: true });
historyScene("history_searching", D.note.searching, { query: D.query, scope: "all", picked: "h1", state: "searching" });
historyScene("history_searching-empty", D.note.searchingEmpty, { query: D.missing, scope: "all", picked: null, state: "searching" });
historyScene("history_by-name", D.note.byName, { query: D.byName, scope: "all", picked: "h4", byName: true });
historyScene("history_copied", D.note.copied, { query: D.query, scope: "all", picked: "h1", copied: true });
historyScene("history_live", D.note.live, { query: D.query, scope: "all", picked: "h3" });
historyScene("history_nothing", D.note.nothing, { query: D.missing, scope: "all", picked: null });
historyScene("history_failed", D.note.failed, { query: D.query, scope: "all", picked: null, state: "failed", failedEmpty: true });
historyScene("history_gone", D.note.gone, { query: D.query, scope: "all", picked: "h2", gone: true });
historyScene("history_outside", D.note.outside, { query: D.query, scope: "all", picked: "h4" });
historyScene("history_no-first", D.note.noFirst, { query: D.query, scope: "all", picked: "h2", noFirst: true });
