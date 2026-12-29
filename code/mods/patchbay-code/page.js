import { PageView } from "./page-view.js";

export function pageSoon(tab, cx, fresh = false) {
  if (!tab.page || tab.view !== "preview" || tab.raw === null) return;
  const { raw, dark } = tab, had = tab.drawnFrom;
  if (!fresh && had && had.raw === raw && had.dark === dark) return;
  tab.drawnFrom = { raw, dark };
  tab.shown ??= new PageView();
  tab.shown.take(tab.path, { dark, fresh }, cx);
}

export function pageAlive(tab, cx) {
  tab.shown?.alive(cx);
}
