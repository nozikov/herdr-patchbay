export const trimmed = (path) => (typeof path === "string" ? path.replace(/\/+$/, "") : "");
export const baseName = (path) => trimmed(path).split("/").pop();

const alike = (path) => trimmed(path).normalize("NFC").toLowerCase();

export function isIn(folder, root) {
  const at = alike(folder), base = alike(root);
  return Boolean(at) && Boolean(base) && (at === base || at.startsWith(`${base}/`));
}

const isPlain = (path) => path.startsWith("/") && !path.split("/").some((part) => part === "." || part === "..");

export const isCopyPlace = (path, root) => isPlain(path) && path.startsWith(`${trimmed(root)}/`)
  && path.slice(trimmed(root).length + 1).split("/").filter(Boolean).length > 1;
