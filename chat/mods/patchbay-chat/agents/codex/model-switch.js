import { seen } from "../screen-wait.js";
import { quiet } from "./screen.js";

const NOTE = /^\s*([•■])\s+(\S.*)$/;

export function lastNote(text) {
  const m = String(text ?? "").split("\n").map((l) => NOTE.exec(l.trimEnd())).filter(Boolean).pop();
  return m ? { refused: m[1] === "■", text: m[2] } : null;
}

export async function switchModel(io, { model, effort }) {
  const before = await io.read();
  if (!quiet(before)) return { ok: false, reason: "notReady" };
  const was = lastNote(before)?.text;
  io.startSend(`/model ${model}${effort ? ` --reasoning=${effort}` : ""}`);
  const wanted = `Model changed to ${[model, effort].filter(Boolean).join(" ")}`;
  const note = await seen(io, (s) => {
    const n = lastNote(s);
    return n && (n.text.startsWith(wanted) || (n.refused && n.text !== was)) ? n : null;
  });
  return note && !note.refused ? { ok: true, meta: { model, effort: effort ?? null } } : { ok: false, reason: "notSwitched" };
}
