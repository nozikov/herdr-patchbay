import { COLUMN, THUMB, THUMB_GAP } from "./look.js";

const STEP_GAP = 6;
export const stepsInset = (tk) => 2 * (tk.size.icon + STEP_GAP) + STEP_GAP;

export const PICTURE_MAX_H = 320, PAIR_MAX_H = 220, PICTURE_GAP = 8;
export const PAGE_W = 420, PAGE_RATIO = 0.625, PAGE_BAR_H = 36;
export const NOTE_H = 20;
export const TILE_X = 18, TILE_X_AT = 3;
export const QUEUED_MAX = 3, QUEUED_THUMB = 22, QUEUED_R = 4;
const NARROWEST_ROOM = 120, STEPS_INSET_MAX = 50;

export const pictureRoom = (chat) => {
  const g = chat.gutter();
  return Math.max(NARROWEST_ROOM, Math.min(chat.width, COLUMN + 2 * g) - 2 * g);
};

export function fitted(pic, maxW, maxH) {
  const scale = Math.min(1, maxW / pic.w, maxH / pic.h);
  return { w: Math.max(1, Math.round(pic.w * scale)), h: Math.max(1, Math.round(pic.h * scale)) };
}

export function layPictures(pics, room) {
  if (pics.length === 1) return [{ x: 0, ...fitted(pics[0], room, PICTURE_MAX_H) }];
  const cell = Math.floor((room - PICTURE_GAP) / 2);
  let x = 0;
  return pics.map((pic) => {
    const size = fitted(pic, cell, PAIR_MAX_H), laid = { x, ...size };
    x += size.w + PICTURE_GAP;
    return laid;
  });
}

export const picturesH = (pics, room) => Math.max(0, ...layPictures(pics, room).map((p) => p.h));

export function layPage(shot, room) {
  const w = Math.min(PAGE_W, room), shotH = shot ? Math.round(w * PAGE_RATIO) : 0;
  return { w, shotH, h: shotH + PAGE_BAR_H };
}

export const stepPicturesPerRow = (room) => Math.max(1, Math.floor((room - STEPS_INSET_MAX + THUMB_GAP) / (THUMB + THUMB_GAP)) - 1);

export function stepPictureAt(x, tk) {
  const from = x - stepsInset(tk), step = THUMB + THUMB_GAP;
  return from >= 0 && from % step <= THUMB ? Math.floor(from / step) : -1;
}
