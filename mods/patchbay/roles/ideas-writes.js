import { parseIdeas, removeIdea, describeIdea, moveIdea } from "../lib/ideas.js";
import { KEPT_MS, restoreIdeas, withRemoved, withoutIds, withoutOld } from "../lib/ideas-removed.js";
import { readIdeas, readRemoved, saveIdeas, saveRemoved } from "../io.js";

const TURN_LOST_MS = 5000;

const allIds = (acts) => acts.flatMap((a) => a.ids);
const note = (what) => console.log(`patchbay: ideas: ${what}`);

export async function inTurn(view, cx, work) {
  const before = view.ideasTurn;
  const mine = (async () => {
    if (before) await Promise.race([before, cx.sleep(TURN_LOST_MS)]);
    try { await work(); } catch {}
  })();
  view.ideasTurn = mine;
  await mine;
  if (view.ideasTurn === mine) view.ideasTurn = null;
}

async function editIdeas(view, edit, failure) {
  const r = await saveIdeas(edit);
  if (!r.ok) note(failure);
  if (r.ok && r.changed) view.publishIdeas(parseIdeas(r.text ?? "").ideas.length);
  return r.ok;
}

const dropIdeas = (view, ids, stays = () => false) => editIdeas(view, (doc) => ids.filter((id) => !stays(id)).reduce(removeIdea, doc), "the removal of a done or deleted idea was not written");

export async function forgetOldRemoved() {
  const { removed } = await readRemoved();
  if (removed.length) await saveRemoved((doc) => withoutOld(doc, Date.now()));
}

function forgetLater(cx) {
  cx.timer.after(KEPT_MS, (cx) => cx.spawn(forgetOldRemoved));
}

async function deleteStep(view, acts, cx) {
  const ids = allIds(acts), offered = acts.flatMap((a) => a.offered ?? []);
  const askedAt = Math.max(...acts.map((a) => a.at));
  const going = (await readIdeas()).ideas.filter((i) => ids.includes(i.id));
  if (!going.length) return;
  const kept = await saveRemoved((doc) => withRemoved(doc, { ideas: going, offered, now: Date.now() }));
  if (!kept.ok) { note("a deleted idea stays: its copy for taking the deletion back was not written"); return; }
  await dropIdeas(view, ids, (id) => view.ideasReturned?.get(id) > askedAt);
  forgetLater(cx);
}

async function restoreStep(view, acts) {
  const ids = allIds(acts);
  view.ideasReturned ??= new Map();
  for (const a of acts) for (const id of a.ids) view.ideasReturned.set(id, a.at);
  const copies = (await readRemoved()).removed.map((r) => r.idea).filter((i) => ids.includes(i.id));
  const sent = new Map(acts.flatMap((a) => a.items ?? []).map((i) => [i.id, i]));
  const back = [...copies, ...[...sent.values()].filter((i) => !copies.some((c) => c.id === i.id))];
  if (!back.length) return;
  const ok = await editIdeas(view, (doc) => restoreIdeas(doc, back), "a deleted idea was not put back");
  if (ok) await saveRemoved((doc) => withoutIds(doc, ids));
}

const describeStep = (view, acts) => editIdeas(view, (doc) => acts.reduce((d, a) => describeIdea(d, a.id, a.body), doc), "a description was not written");

const moveAll = (doc, act, config) => act.ids.reduce((d, id) => moveIdea(d, id, act.projectId, config), doc);
const projectStep = (view, acts) => editIdeas(view, (doc) => acts.reduce((d, a) => moveAll(d, a, view.config), doc), "a new project was not written");

const STEPS = new Map([["done", (view, acts) => dropIdeas(view, allIds(acts))], ["delete", deleteStep], ["restore", restoreStep],
  ["describe", describeStep], ["project", projectStep]]);

function inRuns(acts) {
  const runs = [];
  for (const act of acts) {
    if (runs.at(-1)?.[0].action === act.action) runs.at(-1).push(act);
    else runs.push([act]);
  }
  return runs;
}

export async function ideaWrites(view, acts, cx) {
  for (const run of inRuns(acts)) await STEPS.get(run[0].action)(view, run, cx);
}
