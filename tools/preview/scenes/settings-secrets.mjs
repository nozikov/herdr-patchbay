import { InputState } from "../dom-stub.mjs";
import { both, imp, text, tr, NOW } from "./kit.mjs";
import { settings, SET, FAKE_SECRETS } from "./settings.mjs";

const { formKey } = await imp("ui/settings-secrets-vars-act.js");

const D = text("settings-secrets");
const SECTION_ID = "secrets";
const MINUTE = 60000;
const LIST_HEIGHT = 660;
const OPEN_HEIGHT = 780;
const FORM_HEIGHT = 760;
const OPENED = "DB_PREPROD_PASSWORD";
const SHOWN = "JIRA_TOKEN";
const NARROW = "CONFLUENCE_TOKEN";
const UNREADABLE = "DB_TEST_PASSWORD";

const grantOf = (g, i) => ({ id: `grant-${i}`, file: g.file, display: g.display, project: g.project ?? null });
const secretOf = (x, i) => ({ name: x.name, projects: x.projects, grants: x.grants.map((g, j) => grantOf(g, i * 10 + j)),
  lastGiven: x.lastGivenMin == null ? null : NOW - x.lastGivenMin * MINUTE, unreadable: x.unreadable === true });
const LIST = D.secrets.map(secretOf);
const WITH_BAD_NAME = [...LIST, { name: D.badName, projects: [], grants: [], lastGiven: null, unreadable: false }];
const LINES = D.journal.map((l) => ({ at: NOW - l.min * MINUTE, name: l.name, command: l.command, project: l.project,
  machine: "mac", result: l.result, reason: l.reason ?? null }));

const fake = (list, lines, issuer) => ({ ...FAKE_SECRETS, hasIssuer: async () => issuer,
  secretsList: async () => ({ secrets: list }), secretsJournal: async () => ({ lines }) });

const masked = (value, placeholder = "") => {
  const f = InputState.new({ value, placeholder });
  f.set_masked(true);
  return f;
};

function listed(st, list) {
  st.loads = (st.loads ?? 0) + 1;
  Object.assign(st, { loading: false, error: null, secrets: list });
}

const prepared = (setup, list) => (st) => {
  listed(st, list);
  setup(st);
};

function scene(state, { name = `settings-secrets${state}`, height = LIST_HEIGHT, list = LIST, lines = LINES, issuer = true, about = D.about, setup = () => {} } = {}) {
  const key = state ? state.slice(1) : "list";
  const ctxOpts = { secrets: fake(list, lines, issuer) };
  both(name, { ...SET, height }, (tk) => ({ about, note: D.note[key],
    build: () => settings(tk, SECTION_ID, { ctxOpts, afterInit: prepared(setup, list) }) }));
}

const open = (name) => (st) => { st.open = name; };
const editing = (st, name, value) => {
  st.open = name;
  st.editing = name;
  st.inputs.value = masked(value, tr("settings.secrets.valueHint"));
};
const form = (name, err) => (st) => {
  st.form = { name: InputState.new({ value: name, placeholder: tr("settings.secrets.nameHint") }), value: masked(D.typed), projects: ["patrons"], list: false };
  if (err) st.err["add:name"] = err;
};
const LINES_MOVED = [...D.journalMoved.map((l) => ({ at: NOW - l.min * MINUTE, name: l.name, command: l.command, project: null,
  machine: "mac", result: l.result, reason: null })), ...LINES];
const journalOf = (lines) => (st) => {
  st.jloads = (st.jloads ?? 0) + 1;
  Object.assign(st, { tab: "journal", jloading: false, jerror: null, journal: lines });
};

scene("");
scene("_open", { height: OPEN_HEIGHT, setup: open(OPENED) });
scene("_shown", { height: OPEN_HEIGHT, setup: (st) => { st.open = SHOWN; st.shown = { name: SHOWN, value: D.shownValue }; } });
scene("_change", { height: OPEN_HEIGHT, setup: (st) => editing(st, SHOWN, D.typed) });
scene("_unreadable", { height: OPEN_HEIGHT, setup: (st) => editing(st, UNREADABLE, "") });
scene("_badName", { list: WITH_BAD_NAME });
scene("_add", { about: D.aboutActions, height: FORM_HEIGHT, setup: form(D.newName) });
scene("_addError", { about: D.aboutActions, height: FORM_HEIGHT, setup: form(SHOWN, "exists") });
scene("_confirm", { about: D.aboutActions, height: OPEN_HEIGHT, setup: (st) => { st.open = OPENED; st.confirm = OPENED; } });
scene("_widen", { about: D.aboutActions, height: OPEN_HEIGHT, setup: (st) => { st.open = NARROW; st.widen = NARROW; } });
scene("_waiting", { about: D.aboutActions, height: OPEN_HEIGHT, setup: (st) => { st.open = OPENED; st.busy = `${OPENED}:show`; } });
scene("_error", { about: D.aboutActions, height: OPEN_HEIGHT, setup: (st) => { st.open = OPENED; st.err[`${OPENED}:show`] = "cancelled"; } });
scene("_empty", { about: D.aboutActions, list: [] });
scene("_noIssuer", { about: D.aboutActions, issuer: false, setup: (st) => { st.secrets = null; st.error = "noIssuer"; } });
scene("_journal", { about: D.aboutJournal, setup: journalOf(LINES) });
scene("_journalMoved", { about: D.aboutJournalMoved, setup: journalOf(LINES_MOVED) });
scene("_journalEmpty", { about: D.aboutJournal, lines: [], setup: journalOf([]) });

const V = D.vars;
const VARS_LIST = V.vars.map((x) => ({ name: x.name, value: x.value, changedAt: NOW - x.changedMin * MINUTE }));
const VARS_NAME = "settings-secrets_vars";
const varsLines = V.journal.map((l) => ({ at: NOW - l.min * MINUTE, name: l.name, command: l.command, project: null, machine: "mac", result: l.result, reason: null }));
const MIXED = [...varsLines, ...LINES].sort((a, b) => b.at - a.at);
const VALUE_HINT = "settings.secrets.vars.valueHint";
const NAME_HINT = "settings.secrets.nameHint";
const varField = (value, hint) => InputState.new({ value, placeholder: tr(hint) });
const varsTab = (list, shown) => (st) => {
  Object.assign(st, { tab: "vars", vars: list });
  if (shown) st.varForm = { ...shown, key: formKey(st, shown.editing) };
};
const editForm = (x) => ({ name: varField(x.name, NAME_HINT), value: varField(x.value, VALUE_HINT), editing: x.name });
function varsScene(state, note, { list = VARS_LIST, shown = null, about = V.about, issuer = true, lines = LINES, setup = varsTab(list, shown), name = `${VARS_NAME}${state}` } = {}) {
  const ctxOpts = { secrets: fake(LIST, lines, issuer) };
  both(name, { ...SET, height: FORM_HEIGHT }, (tk) => ({ about, note,
    build: () => settings(tk, SECTION_ID, { ctxOpts, afterInit: prepared(setup, LIST) }) }));
}
const typed = () => ({ name: varField(V.newName, NAME_HINT), value: varField(V.newValue, VALUE_HINT), editing: null });
varsScene("", V.note.list);
varsScene("Copied", V.note.copied, { setup: (st) => { varsTab(VARS_LIST, null)(st); st.copied = VARS_LIST[0].name; st.copiedAt = NOW; } });
varsScene("Empty", V.note.empty, { list: [] });
varsScene("Add", V.note.add, { shown: typed() });
varsScene("Edit", V.note.edit, { shown: editForm(VARS_LIST[0]) });
varsScene("NoIssuer", V.note.noIssuer, { issuer: false, setup: (st) => { st.verror = "noIssuer"; st.tab = "vars"; } });
const STATES = { about: V.aboutStates };
varsScene("Off", V.note.off, { ...STATES, setup: (st) => { varsTab([], null)(st); st.varsOff = true; } });
varsScene("NoSecret", V.note.noSecret, { ...STATES, setup: (st) => { varsTab([], typed())(st); st.err["var:add"] = "noSecret"; } });
const ROW_ACTED = 2;
varsScene("Waiting", V.note.waiting, { ...STATES, setup: (st) => { varsTab(VARS_LIST, null)(st); st.busy = `var:${ROW_ACTED}:remove`; } });
varsScene("Error", V.note.error, { ...STATES, setup: (st) => { varsTab(VARS_LIST, null)(st); st.err[`var:${ROW_ACTED}:remove`] = "store"; } });
varsScene("", V.note.lastSecret, { ...STATES, name: "settings-secrets_lastSecret", setup: (st) => { st.open = OPENED; st.err[`${OPENED}:remove`] = "lastSecret"; } });
varsScene("Journal", V.note.journal, { about: V.aboutJournal, lines: MIXED, setup: journalOf(MIXED) });
