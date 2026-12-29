export const LIMIT = 256000;
const SIPS = "/usr/bin/sips";
const MAGIC_BYTES_READ = 12;

export function shrinkArgv(tool, src, dst) {
  if (tool === "sips") return ["sips", "-Z", "1600", "-s", "format", "jpeg", src, "--out", dst];
  return ["magick", src, "-resize", "1600x1600>", "-quality", "85", dst];
}

export function magicOf(b) {
  const at = (i, list) => list.every((v, k) => b?.[i + k] === v);
  if (at(0, [0x89, 0x50, 0x4e, 0x47])) return "png";
  if (at(0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (at(0, [0x47, 0x49, 0x46, 0x38])) return "gif";
  if (at(0, [0x52, 0x49, 0x46, 0x46]) && at(8, [0x57, 0x45, 0x42, 0x50])) return "webp";
  return null;
}

const regularFileUpTo = (st, max) => Boolean(st?.file) && Number.isFinite(st.size) && st.size > 0 && st.size <= max;

async function picture(io, path, max) {
  const st = await io.stat(path);
  if (!regularFileUpTo(st, max)) return null;
  const kind = magicOf(await io.head(path, MAGIC_BYTES_READ));
  return kind ? { size: st.size, kind } : null;
}

export async function findTool(io) {
  if (await io.exists(SIPS)) return "sips";
  const r = await io.run(["magick", "-version"]);
  return r?.code === 0 ? "magick" : null;
}

export async function pickShrink(io, path) {
  if (typeof path !== "string" || !path.startsWith("/")) return path;
  const pic = await picture(io, path, Infinity);
  if (!pic || pic.size <= LIMIT || (pic.kind !== "png" && pic.kind !== "jpeg")) return path;
  const tool = await io.tool();
  if (!tool) return path;
  const dst = await io.dest();
  const r = await io.run(shrinkArgv(tool, path, dst));
  if (r?.code !== 0) return path;
  return (await wholeJpeg(io, dst, pic.size - 1)) ? dst : path;
}

async function wholeJpeg(io, path, max) {
  const out = await picture(io, path, max);
  if (out?.kind !== "jpeg") return false;
  const end = await io.tail(path, out.size, 2);
  return end?.[0] === 0xff && end?.[1] === 0xd9;
}
