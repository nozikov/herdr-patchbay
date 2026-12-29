import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { HUES } from "../lib/config.js";
import { TYPES, tildePath, errorKey, setWorld, deleteWorld, rawWorlds } from "../lib/worlds.js";
import { setProject, addProjectPath, removeProjectPath, removeProject } from "../lib/worlds-projects.js";
import { icon } from "./icons.js";
import { worldCell, somePic } from "./kit.js";
import { pictureRows } from "./settings-world-picture.js";
import { errorLine, withError } from "./settings-error.js";
import {
  segmented, select, toggle, chips, textInput, swatches, settingRow, sectionHeading, sectionNote, button,
} from "./controls.js";

const MONO = "JetBrains Mono";
const LIST_WIDTH = 176;
const folderName = (p) => p.replace(/\/+$/, "").split("/").pop() || p;

export function pageContext(ctx) {
  const { t, tk, state: st } = ctx;
  const pics = new Map((ctx.config?.worlds ?? []).map((x) => [x.id, x.pic]));
  const all = rawWorlds(ctx.raw).map((x) => ({ ...x, pic: pics.get(x.id) ?? null }));
  const w = all.find((x) => x.id === st.world) ?? all[0] ?? null;
  st.world = w?.id ?? null;
  const p = w?.projects.find((x) => x.id === st.open) ?? null;
  if (!p) st.open = null;
  const v = { ctx, t, tk, c: tk.color, st, inp: st.inputs, all, w, p, folders: ctx.folders ?? {} };
  v.bind = (key, owner, value) => {
    if (st.bound[key] !== owner) {
      st.bound[key] = owner;
      st.err[key] = null;
      v.inp[key].set_value(value);
    } else if (!st.focus[key] && !st.err[key] && v.inp[key].value() !== value) v.inp[key].set_value(value);
  };
  v.save = (edit, cx, ok, field) => ctx.save(edit, cx).then((r) => {
    if (r?.ok) ok?.();
    else if (field && errorKey(r?.error)) { st.err[field] = errorKey(r.error); cx.notify(); }
    return r;
  });
  v.fail = (key, err, cx) => { st.err[key] = err; cx.notify(); return Boolean(err); };
  v.pick = (cx, then) => cx.spawn(async (cx) => {
    const picked = await ctx.pickFolder(t("settings.worlds.pick"));
    if (picked) await then(tildePath(picked, ctx.home), cx);
    cx.notify();
  });
  const said = (key) => (st.err[key] ? t(st.err[key]) : null);
  v.err = (key) => errorLine(v.c, said(key));
  v.field = (control, key) => withError(control, said(key), v.c);
  v.input = (id, key, o = {}) => textInput(id, v.inp[key], { focused: Boolean(st.focus[key]), ...o }, tk);
  v.startAdd = (what) => (_e, cx) => { st.adding = what; st.err = {}; st.confirm = false; cx.notify(); };
  v.cancel = (_e, cx) => { st.adding = null; st.err = {}; cx.notify(); };
  return v;
}

export const cancelButton = (v, id, onClick) => button(id, v.t("settings.worlds.cancel"), { ghost: true, onClick }, v.tk);
const nameRow = (v, id, key) => settingRow(v.t("settings.worlds.name"), null, v.field(v.input(id, key), key), v.tk);

function newWorldForm(v) {
  const { t, tk, st } = v;
  return v_flex().mt(8).gap(4)
    .child(v.input("pb-w-new", "newWorld", { width: LIST_WIDTH }))
    .when(Boolean(st.err.newWorld), (x) => x.child(v.err("newWorld")))
    .child(h_flex().gap(4)
      .child(button("pb-w-new-add", t("settings.worlds.add"), { primary: true, onClick: (_e, cx) => st.act.newWorld(cx) }, tk))
      .child(cancelButton(v, "pb-w-new-cancel", v.cancel)));
}

export function worldList(v) {
  const { t, tk, c, st } = v;
  const row = (x) => {
    const on = x.id === st.world;
    return h_flex().id(`pb-w-${x.id}`).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r)
      .when(on, (s) => s.bg(c.sel).font_weight(500))
      .when(!on, (s) => s.cursor_pointer().hover((h) => h.bg(c.raise))
        .on_click((_e, cx) => { cx.stop_propagation(); st.world = x.id; st.open = null; st.adding = null; st.err = {}; cx.notify(); }))
      .child(worldCell(x, somePic(v.all), tk))
      .child(div().flex_1().min_w(0).truncate().child(x.name || x.id))
      .child(div().flex_none().text_size(11).text_color(c.fg3).child(String(x.projects.length)));
  };
  return v_flex().w(LIST_WIDTH).flex_none().gap(2)
    .child(sectionHeading(t("settings.worlds.worlds"), tk, { first: true }))
    .children(v.all.map(row))
    .child(st.adding === "world" ? newWorldForm(v)
      : div().mt(8).pl(14).child(button("pb-w-add", t("settings.worlds.addWorld"), { ghost: true, onClick: v.startAdd("world") }, tk)));
}

export const noWorld = (v) => v_flex().flex_1().min_w(0).child(sectionNote(v.t("settings.worlds.none"), v.tk));

function deleteControl(v) {
  const { t, tk, c, st, w } = v;
  if (!st.confirm) return button("pb-w-delete", t("settings.worlds.delete"), { enabled: w.count === 0, onClick: (_e, cx) => { st.confirm = true; cx.notify(); } }, tk);
  return h_flex().gap(4).items_center()
    .child(div().text_size(12).text_color(c.fg2).child(t("settings.worlds.deleteAsk", { name: w.name || w.id })))
    .child(button("pb-w-delete-yes", t("settings.worlds.delete"), {
      onClick: (_e, cx) => v.save((raw) => deleteWorld(raw, w.id), cx, () => { st.world = null; st.confirm = false; v.ctx.pictures?.drop(w.picture); }, "deleteWorld") }, tk))
    .child(cancelButton(v, "pb-w-delete-no", (_e, cx) => { st.confirm = false; cx.notify(); }));
}

export function worldForm(v) {
  const { t, tk, st, w } = v;
  const set = (key, val, cx) => v.save((raw) => setWorld(raw, w.id, key, val), cx);
  const del = deleteControl(v);
  return v_flex().flex_1().min_w(0)
    .child(sectionHeading(t("settings.worlds.world"), tk, { first: true }))
    .child(nameRow(v, "pb-w-name", "worldName"))
    .child(settingRow(t("settings.worlds.hue"), null,
      swatches("pb-w-hue", [...HUES].sort((a, b) => a - b), w.hue, (h, _e, cx) => set("hue", h, cx), tk), tk))
    .children(pictureRows(v))
    .child(settingRow(t("settings.worlds.collapsed"), null, toggle("pb-w-collapsed", w.collapsed, (on, _e, cx) => set("collapsed", on, cx), tk), tk))
    .child(settingRow(t("settings.worlds.deleteWorld"), w.count > 0 ? t("settings.worlds.delete.sub") : null, v.field(del, "deleteWorld"), tk))
    .child(sectionHeading(t("settings.worlds.projects"), tk))
    .children(w.projects.map((x) => projectCard(v, x)))
    .child(st.adding === "project" ? newProjectForm(v)
      : div().mt(8).child(button("pb-p-add", t("settings.worlds.addProject"), { onClick: v.startAdd("project") }, tk)));
}

function projectHead(v, x, open) {
  const { t, tk, c, st, folders } = v;
  const missing = x.folder && folders[x.folder] === false;
  return h_flex().id(`pb-p-${x.id}`).h(tk.size.row + 4).flex_none().px(8).gap(8).items_center().cursor_pointer()
    .on_click((_e, cx) => { cx.stop_propagation(); st.open = open ? null : x.id; st.list = null; st.removing = null; st.err.removeProject = null; cx.notify(); })
    .child(icon(open ? "chevron-down" : "chevron-right", c.fg3, tk))
    .child(div().flex_none().font_weight(600).child(x.name || x.id))
    .child(div().flex_1().min_w(0).truncate().font_family(MONO).text_size(11).text_color(c.fg3).child(x.folder || " "))
    .when(Boolean(missing), (s) => s.child(div().flex_none().text_size(11).text_color(c.wait).child(t("settings.worlds.err.noFolder"))));
}

export function projectCard(v, x) {
  const { tk, c, st } = v;
  const open = x.id === st.open;
  const head = projectHead(v, x, open);
  const card = v_flex().mb(8).rounded(tk.size.r).border_1().border_color(c.line).child(head);
  return open ? card.child(projectBody(v, x)) : card;
}

function projectFolder(v, x) {
  const { t, tk, st, inp, folders, w } = v;
  const choose = (_e, cx) => v.pick(cx, async (dir, cx) => {
    inp.folder.set_value(dir);
    st.err.folder = null;
    folders[dir] = true;
    await v.save((raw) => setProject(raw, w.id, x.id, "folder", dir), cx);
  });
  return v.field(h_flex().gap(4)
    .child(v.input("pb-p-folder", "folder", { mono: true, width: 240 }))
    .child(button("pb-p-choose", t("settings.worlds.choose"), { onClick: choose }, tk)), "folder");
}

function projectRemove(v, x) {
  const { t, tk, c, st, w } = v;
  const ask = () => h_flex().gap(4).items_center()
    .child(div().text_size(12).text_color(c.fg2).child(t("settings.worlds.removeAsk", { name: x.name || x.id })))
    .child(button("pb-p-remove-yes", t("settings.worlds.remove"), {
      onClick: (_e, cx) => v.save((raw) => removeProject(raw, w.id, x.id), cx, () => { st.open = null; st.removing = null; }, "removeProject") }, tk))
    .child(cancelButton(v, "pb-p-remove-no", (_e, cx) => { st.removing = null; cx.notify(); }));
  return v.field(st.removing === x.id ? ask()
    : button("pb-p-remove", t("settings.worlds.remove"), { onClick: (_e, cx) => { st.removing = x.id; cx.notify(); } }, tk), "removeProject");
}

function projectBody(v, x) {
  const { t, tk, c, st, w, ctx } = v;
  const set = (key, val, cx) => v.save((raw) => setProject(raw, w.id, x.id, key, val), cx);
  const paths = (key) => chips(`pb-p-${key}`, x[key].map((val, k) => ({ key: k, label: key === "repos" ? folderName(val) : val, mono: true })), {
    onRemove: (k, _e, cx) => v.save((raw) => removeProjectPath(raw, w.id, x.id, key, x[key][k]), cx),
    onAdd: (_e, cx) => v.pick(cx, (dir, cx) => v.save((raw) => addProjectPath(raw, w.id, x.id, key, dir), cx)),
    width: 240,
  }, tk);
  const grouping = [["default", t("settings.grouping.default")], ...["auto", "always", "never"].map((g) => [g, t(`settings.grouping.${g}`)])];
  const type = () => select("pb-p-type", {
    value: x.type, open: st.list === "type", width: 160,
    options: TYPES.map((k) => ({ value: k, label: t(`settings.type.${k}`) })),
    onToggle: (_e, cx) => { st.list = st.list === "type" ? null : "type"; cx.notify(); },
    onPick: (k, _e, cx) => { st.list = null; set("type", k, cx); cx.notify(); },
  }, tk);
  return v_flex().px(12).border_t_1().border_color(c.lineSoft)
    .child(nameRow(v, "pb-p-name", "projectName"))
    .child(settingRow(t("settings.worlds.folder"), null, projectFolder(v, x), tk))
    .child(settingRow(t("settings.worlds.type"), null, type(), tk))
    .child(settingRow(t("settings.worlds.repos"), t("settings.worlds.repos.sub"), paths("repos"), tk))
    .child(settingRow(t("settings.worlds.worktrees"), t("settings.worlds.worktrees.sub"), paths("worktreeRoots"), tk))
    .child(settingRow(t("settings.worlds.base"), t("settings.worlds.base.sub"),
      v.field(v.input("pb-p-base", "baseBranch", { mono: true, width: 240 }), "baseBranch"), tk))
    .child(settingRow(t("settings.worlds.cleanup"), t("settings.worlds.cleanup.sub"),
      v.field(button("pb-p-worktrees", t("settings.worlds.cleanup.open"), { onClick: () => ctx.worktrees?.(x.id) }, tk)), tk))
    .child(settingRow(t("settings.worlds.grouping"), null,
      segmented("pb-p-grouping", grouping, x.grouping ?? "default", (g, _e, cx) => set("grouping", g === "default" ? null : g, cx), tk), tk))
    .child(settingRow(t("settings.worlds.removeProject"), t("settings.worlds.remove.sub"), projectRemove(v, x), tk));
}

export function newProjectForm(v) {
  const { t, tk, c, st } = v;
  const folder = () => v.field(h_flex().gap(8).items_center()
    .child(div().max_w(240).truncate().font_family(MONO).text_size(11).text_color(st.newFolder ? c.fg2 : c.fg3)
      .child(st.newFolder ?? t("settings.worlds.noFolder")))
    .child(button("pb-p-new-choose", t("settings.worlds.choose"), {
      onClick: (_e, cx) => v.pick(cx, async (dir) => { st.newFolder = dir; st.err.newFolder = null; }) }, tk)), "newFolder");
  return v_flex().mt(8).px(12).py(4).rounded(tk.size.r).border_1().border_color(c.line)
    .child(nameRow(v, "pb-p-new-name", "newName"))
    .child(settingRow(t("settings.worlds.id"), t("settings.worlds.id.sub"), v.field(v.input("pb-p-new-id", "newId", { mono: true }), "newId"), tk))
    .child(settingRow(t("settings.worlds.folder"), null, folder(), tk))
    .child(settingRow(t("settings.worlds.type"), null,
      segmented("pb-p-new-type", TYPES.map((k) => [k, t(`settings.type.${k}`)]), st.newType, (k, _e, cx) => { st.newType = k; cx.notify(); }, tk), tk))
    .child(h_flex().py(8).gap(4)
      .child(button("pb-p-new-add", t("settings.worlds.add"), { primary: true, onClick: (_e, cx) => st.act.addProject(cx) }, tk))
      .child(cancelButton(v, "pb-p-new-cancel", v.cancel)));
}
