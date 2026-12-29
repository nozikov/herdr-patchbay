import { h_flex, InputState } from "gpui-base";
import { resetSection } from "../lib/settings.js";
import { goodRef } from "../lib/config.js";
import {
  newWorldId, newProjectId, checkName, checkFolder, checkNewProject, addWorld, setWorld,
} from "../lib/worlds.js";
import { addProject, setProject } from "../lib/worlds-projects.js";
import { findOnSite, forgetSiteOfAnotherWorld, dropDraft } from "./settings-world-picture.js";
import { pageContext, worldList, worldForm, noWorld } from "./settings-worlds-parts.js";

const SITE_EXAMPLE = "example.com";
const SAVED_ON_ENTER_OR_BLUR = ["worldName", "projectName", "folder", "baseBranch"];
const SAVED_ON_ENTER_ONLY = ["newWorld", "newName", "newId", "site"];

function bindFields(v) {
  const { w, p } = v;
  const mine = p ? `${w.id}/${p.id}` : null;
  if (v.st.bound.worldName !== (w?.id ?? null)) v.st.confirm = false;
  v.bind("worldName", w?.id ?? null, w?.name ?? "");
  forgetSiteOfAnotherWorld(v);
  v.bind("projectName", mine, p?.name ?? "");
  v.bind("folder", mine, p?.folder ?? "");
  v.bind("baseBranch", mine, p?.baseBranch ?? "");
}

function nameAction(v, key) {
  const { inp, w, p } = v;
  return (cx) => {
    const owner = key === "worldName" ? w : p;
    if (!owner) return;
    const val = inp[key].value();
    if (v.fail(key, checkName(val), cx) || val.trim() === owner.name) return;
    v.save((raw) => (owner === w ? setWorld(raw, w.id, "name", val) : setProject(raw, w.id, p.id, "name", val)), cx, null, key);
  };
}

function newWorldAction(v) {
  const { st, inp } = v;
  return (cx) => {
    const val = inp.newWorld.value();
    if (v.fail("newWorld", checkName(val), cx)) return;
    let id = null;
    v.save((raw) => addWorld(raw, { id: (id = newWorldId(raw, val)), name: val }), cx, () => {
      st.world = id; st.adding = null; inp.newWorld.set_value("");
    }, "newWorld");
  };
}

function projectActions(v) {
  const { inp, ctx, w, p, folders } = v;
  return {
    folder: (cx) => {
      if (!p) return;
      const val = inp.folder.value().trim();
      if (val === p.folder) { v.fail("folder", null, cx); return; }
      if (v.fail("folder", checkFolder(val, true), cx)) return;
      cx.spawn(async (cx) => {
        const there = await ctx.isFolder(val);
        if (v.fail("folder", checkFolder(val, there), cx)) return;
        folders[val] = true;
        await v.save((raw) => setProject(raw, w.id, p.id, "folder", val), cx, null, "folder");
      });
    },
    baseBranch: (cx) => {
      if (!p) return;
      const val = inp.baseBranch.value().trim();
      if (val === (p.baseBranch ?? "")) { v.fail("baseBranch", null, cx); return; }
      if (v.fail("baseBranch", val && !goodRef(val) ? "settings.worlds.err.branch" : null, cx)) return;
      v.save((raw) => setProject(raw, w.id, p.id, "baseBranch", val), cx, null, "baseBranch");
    },
  };
}

function addProjectAction(v) {
  const { st, inp, ctx, w, folders } = v;
  return (cx) => {
    if (!w) return;
    const f = { name: inp.newName.value(), id: inp.newId.value().trim().normalize("NFC").toLowerCase(), folder: st.newFolder ?? "", type: st.newType };
    cx.spawn(async (cx) => {
      const there = f.folder ? await ctx.isFolder(f.folder) : false;
      const errs = checkNewProject(f, ctx.raw, there);
      Object.assign(st.err, { newName: errs.name ?? null, newId: errs.id ?? null, newFolder: errs.folder ?? null });
      if (Object.keys(errs).length) { cx.notify(); return; }
      await v.save((raw) => addProject(raw, w.id, f), cx, () => {
        folders[f.folder] = true;
        st.adding = null; st.open = f.id; st.newFolder = null; st.autoId = "";
        inp.newName.set_value(""); inp.newId.set_value("");
      }, "newId");
      cx.notify();
    });
  };
}

function actionsOnThisDrawing(v) {
  const { st, inp, ctx } = v;
  return {
    worldName: nameAction(v, "worldName"),
    newWorld: newWorldAction(v),
    projectName: nameAction(v, "projectName"),
    ...projectActions(v),
    newNameChanged: () => {
      const id = inp.newId.value();
      const typedOver = id !== st.autoId && id !== "";
      if (typedOver) return;
      st.autoId = newProjectId(ctx.raw, inp.newName.value());
      inp.newId.set_value(st.autoId);
    },
    newName: (cx) => st.act.addProject(cx),
    newId: (cx) => st.act.addProject(cx),
    addProject: addProjectAction(v),
    site: (cx) => findOnSite(v, cx),
  };
}

export const worlds = {
  id: "worlds",
  title: (t) => t("settings.section.worlds"),

  init(ctx) {
    const st = ctx.state;
    Object.assign(st, { world: null, open: null, adding: null, confirm: false, removing: null, list: null, err: {}, focus: {},
      bound: {}, draft: null, newFolder: null, newType: "code-product", autoId: "" });
    st.inputs = {};
    for (const k of [...SAVED_ON_ENTER_OR_BLUR, ...SAVED_ON_ENTER_ONLY]) {
      const s = InputState.new({ value: "", ...(k === "site" ? { placeholder: SITE_EXAMPLE } : {}) });
      s.on("submit", (_e, cx) => st.act?.[k]?.(cx));
      s.on("focus", (_e, cx) => { st.focus[k] = true; cx.notify(); });
      s.on("blur", (_e, cx) => {
        st.focus[k] = false;
        if (SAVED_ON_ENTER_OR_BLUR.includes(k)) st.act?.[k]?.(cx);
        cx.notify();
      });
      st.inputs[k] = s;
    }
    st.inputs.newName.on("change", (_e, cx) => { st.act?.newNameChanged?.(); cx.notify(); });
  },

  render(ctx) {
    const v = pageContext(ctx);
    bindFields(v);
    ctx.state.act = actionsOnThisDrawing(v);
    const left = worldList(v);
    if (!v.w) return [h_flex().items_start().gap(24).child(left).child(noWorld(v))];
    const right = worldForm(v);
    return [h_flex().items_start().gap(24).child(left).child(right)];
  },

  leave: (ctx) => dropDraft(ctx.state, ctx.pictures),

  reset: (raw) => resetSection(raw, "worlds"),
};
