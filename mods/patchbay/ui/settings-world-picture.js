import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { rawWorlds, setWorld } from "../lib/worlds.js";
import { PICTURES_AT } from "../lib/world-mark.js";
import { worldMark } from "./kit.js";
import { settingRow, button, FILLED_HEIGHT } from "./controls.js";

const LOOK_PX = 40;
const LOOK_R = 8;

const errorOf = (kind) => `settings.worlds.err.pic.${kind}`;
const usedIn = (raw) => rawWorlds(raw).map((w) => w.picture).filter(Boolean);
const bigPic = (pic, px) => image(pic).size(px).flex_none().rounded(LOOK_R);
const draftOf = ({ st, w }) => (st.draft?.world === w.id ? st.draft : null);

export function dropDraft(st, pictures) {
  if (st.draft?.name) pictures?.drop(st.draft.name);
  st.draft = null;
}

export function forgetSiteOfAnotherWorld({ st, inp, w }) {
  const owner = w?.id ?? null;
  if (st.bound.site === owner) return;
  st.bound.site = owner;
  Object.assign(st.err, { site: null, picture: null });
  inp.site.set_value("");
}

function getPicture(v, field, ask, cx) {
  const { ctx, st, w } = v;
  dropDraft(st, ctx.pictures);
  const draft = { world: w.id, busy: true, name: null };
  st.draft = draft;
  Object.assign(st.err, { site: null, picture: null });
  cx.notify();
  cx.spawn(async (cx) => {
    const got = await ask(usedIn(ctx.raw));
    if (st.draft !== draft) { ctx.pictures.drop(got.name); return; }
    if (got.name) Object.assign(draft, { busy: false, name: got.name });
    else { st.draft = null; st.err[field] = errorOf(got.error); }
    cx.notify();
  });
}

export function findOnSite(v, cx) {
  if (!v.w || draftOf(v)?.busy) return;
  const address = v.inp.site.value();
  getPicture(v, "site", (used) => v.ctx.pictures.fromSite(address, used), cx);
}

function chooseFile(v, cx) {
  cx.spawn(async (cx) => {
    const path = await v.ctx.pictures.pick(v.t("settings.worlds.picture.pick"));
    if (path) getPicture(v, "picture", (used) => v.ctx.pictures.fromFile(path, used), cx);
  });
}

function setPicture(v, name, cx) {
  const { ctx, st, w } = v;
  v.save((raw) => setWorld(raw, w.id, "picture", name), cx, () => {
    if (st.draft?.name === name) st.draft = null;
    ctx.pictures.drop(w.picture);
  });
}

function draftRow(v, draft) {
  const { t, tk, c, st, ctx, w } = v;
  const pic = `${PICTURES_AT}/${draft.name}`;
  const asInList = h_flex().h(tk.size.row).min_w(0).px(8).gap(8).items_center().rounded(tk.size.r).bg(c.side)
    .child(worldMark(w.hue, tk, pic)).child(div().min_w(0).truncate().font_weight(600).child(w.name || w.id));
  return settingRow(t("settings.worlds.picture"), t("settings.worlds.picture.look"), h_flex().min_w(0).gap(8).items_center()
    .child(asInList).child(bigPic(pic, LOOK_PX))
    .child(button("pb-w-pic-set", t("settings.worlds.picture.set"), { primary: true, onClick: (_e, cx) => setPicture(v, draft.name, cx) }, tk))
    .child(button("pb-w-pic-no", t("settings.worlds.cancel"), { ghost: true, onClick: (_e, cx) => { dropDraft(st, ctx.pictures); cx.notify(); } }, tk)), tk);
}

function pictureRow(v, busy) {
  const { t, tk, w } = v;
  const has = Boolean(w.pic);
  return settingRow(t("settings.worlds.picture"), has ? null : t("settings.worlds.picture.sub"), v.field(h_flex().gap(8).items_center()
    .when(has, (x) => x.child(bigPic(w.pic, FILLED_HEIGHT)))
    .child(button("pb-w-pic-file", t(has ? "settings.worlds.picture.other" : "settings.worlds.picture.choose"), { enabled: !busy, onClick: (_e, cx) => chooseFile(v, cx) }, tk))
    .when(Boolean(w.picture), (x) => x.child(button("pb-w-pic-del", t("settings.worlds.picture.remove"), { ghost: true, enabled: !busy, onClick: (_e, cx) => setPicture(v, null, cx) }, tk))), "picture"), tk);
}

function siteRow(v, busy) {
  const { t, tk } = v;
  return settingRow(t("settings.worlds.site"), t("settings.worlds.site.sub"), v.field(h_flex().gap(4)
    .child(v.input("pb-w-site", "site"))
    .child(button("pb-w-site-find", t(busy ? "settings.worlds.site.finding" : "settings.worlds.site.find"), { enabled: !busy, onClick: (_e, cx) => findOnSite(v, cx) }, tk)), "site"), tk);
}

export function pictureRows(v) {
  const draft = draftOf(v), busy = Boolean(draft?.busy);
  return [draft?.name ? draftRow(v, draft) : pictureRow(v, busy), siteRow(v, busy)];
}
