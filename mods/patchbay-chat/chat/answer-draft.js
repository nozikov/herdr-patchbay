import { newMessage } from "./send.js";

export function keepAnswer(chat, st = chat.ans) {
  const at = st?.target;
  if (!at) return;
  st.dropped = true;
  const words = st.other.filter((s, i) => i !== st.typing && s?.trim()).join("\n\n");
  st.other = st.other.map((s, i) => (i === st.typing ? s : ""));
  if (!words) return;
  keepWords(chat, words, at);
}

export function keepWords(chat, words, at) {
  if (chat.addr === at.addr && chat.kind === at.kind && !chat.box.value().trim()) {
    chat.setBox(words, chat.files);
    chat.draftSig = "";
  } else chat.queueOf(at.addr).unshift({ ...newMessage(at.addr, at.machine, at.kind, words, []), stopped: true });
}

export function takeOwn(chat, st) {
  st.target = { addr: chat.addr, kind: chat.kind, machine: chat.machine };
  return st;
}
