export const PICTURES_AT = "data/patchbay/world-pictures";
const PICTURE_NAME = /^w-[a-z0-9]+-[a-z0-9]+\.png$/;
const OURS = /^w-([a-z0-9]+)-[a-z0-9]+\.(?:png|tmp)$/;
const WINDOW_MAY_BE_OPEN_MS = 3600000;
const RANDOM_CHARS = 10;

export const isPictureName = (name) => typeof name === "string" && PICTURE_NAME.test(name);
export const newPictureName = (now, random) => `w-${now.toString(36)}-${random.toString(36).slice(2, 2 + RANDOM_CHARS) || "0"}.png`;

export function leftovers(names, used, now) {
  return names.filter((name) => {
    const made = parseInt(OURS.exec(name)?.[1] ?? "", 36);
    return now - made > WINDOW_MAY_BE_OPEN_MS && !used.includes(name);
  });
}

export function markOf(from) {
  return { hue: from?.hue ?? null, ...(from?.pic ? { pic: from.pic } : {}) };
}
