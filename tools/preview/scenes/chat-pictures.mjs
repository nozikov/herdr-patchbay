import { writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { both, text as catalog, modImp, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";

const D = catalog("chat-pictures");
const { tokens } = await modImp("patchbay", "lib/tokens.js");
const FILES = join(tmpdir(), "patchbay-preview-chat");
mkdirSync(FILES, { recursive: true });
const WIDTH = 760, SIZE = { width: WIDTH, height: 640, bg: (tk) => tk.color.panel, measure: "m0-" };
const LOG = "/logs/s.jsonl";

const block = ([x, y, w, h], fill, r = 6) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const card = (k, [x, y, w, h]) => block([x, y, w, h], k.panel, 12) + block([x + w * 0.3, y + 30, w * 0.4, 14], k.acc)
  + [74, 112].map((dy) => block([x + 20, y + dy, w - 40, 28], k.raise)).join("") + block([x + 20, y + 156, w - 40, 30], k.btn ?? k.acc);
const SAMPLES = {
  phone: { w: 960, h: 640, draw: (k) => card(k, [288, 40, 384, 560]) },
  form: { w: 480, h: 320, draw: (k) => card(k, [24, 24, 432, 272]) },
  page: { w: 1280, h: 800, draw: (k) => block([40, 32, 704, 20], k.fg) + block([40, 64, 486, 10], k.fg3) + [0, 1, 2].map((i) => card(k, [40 + i * 413, 104, 373, 656])).join("") },
};

function sample(c, name) {
  const k = String(c.tk.color.panel).startsWith("var(") ? tokens(c.tk.dark).color : c.tk.color;
  const { w, h, draw } = SAMPLES[name], path = join(FILES, `agent-${name}-${c.tk.dark ? "d" : "l"}-${String(k.panel).slice(1)}.svg`);
  writeFileSync(path, `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${block([0, 0, w, h], k.canvas, 0)}${draw(k)}</svg>`);
  return { path, w, h };
}

const step = (id, kind, key, params, more = {}) => ({ id, kind, count: 1, lines: [{ key, params }], ...more });
const read = (id, path) => step(id, "read", "tool.read", { path }, { pics: true, out: 1 });
const SHOTS = { kind: "tools", id: "t1", steps: [step("s1", "run", "tool.bash", { desc: "Screenshots of the login page", cmd: "node shoot.mjs" }),
  read("s2", "shots/390.png"), read("s3", "shots/768.png"), read("s4", "shots/1440.png")] };
const agent = (id, text) => ({ kind: "agent", id, text });
const ok = (c, ...names) => ({ state: "ok", pics: names.map((n) => sample(c, n)) });
const inAnswers = (c, id) => ({ [`${id}|/p/phone.png`]: ok(c, "phone"), [`${id}|/p/form.png`]: ok(c, "form"),
  [`${id}|/p/login-variants.html`]: { state: "ok", shot: sample(c, "page") }, [`${id}|/p/report.html`]: { state: "ok", shot: { path: null } },
  [`${id}|/p/login-dark.png`]: { state: "gone" }, [`${id}|/p/poster-print.png`]: { state: "big" }, [`${id}|/p/broken.webp`]: { state: "bad" } });

function withPictures(c, known) {
  c.tail.path = LOG;
  c.pictures = new Map(Object.entries(known).map(([key, v]) => [key.startsWith("here|") ? key : `${LOG}|${key}`, v]));
}

function scene(state, items, edit = () => {}) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "idle", width: WIDTH }), at = c.conv.items[0].at ?? 0;
    c.conv.items = items.map((x, i) => ({ ...x, at: at + i * 4000 }));
    withPictures(c, { ...inAnswers(c, "a2"), "u1|own": ok(c, "phone"), "s2|1": ok(c, "form"), "s3|1": ok(c, "phone"), "s4|1": ok(c, "page"), "here|/b/1.png": ok(c, "phone"), "here|/b/2.png": ok(c, "form") });
    edit(c);
    return c;
  });
  both(`ChatAgentPictures_${state}`, SIZE, (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}
const asked = { kind: "user", id: "u1", text: D.ask };

scene("answer", [asked, agent("a2", D.answer)]);
scene("pair", [asked, agent("a2", D.pair)]);
scene("steps", [asked, SHOTS, agent("a2", D.steps)], (c) => { c.workOpen.add("w:a2"); c.opened.add("t1"); });
scene("page", [asked, agent("a2", D.page)]);
scene("notes", [asked, agent("a2", D.notesText)]);
const SENT = { kind: "sent", id: "a2", call: "c1", text: D.sentCaption, files: ["/p/phone.png", "/p/form.png", "/p/report.html", "/p/report.xlsx", "/p/old.pdf"] };
scene("sent", [asked, SENT], (c) => c.pictures.set(`${LOG}|a2|there:/p/report.xlsx\n/p/old.pdf`, { state: "part", found: { "/p/report.xlsx": { dir: false }, "/p/old.pdf": null } }));
const own = [{ kind: "user", id: "u1", text: D.ownAsk, images: 1 }, agent("a2", D.ownReply)];
scene("own", own);
scene("box", own.slice(1), (c) => {
  c.files = [{ path: "/b/1.png", name: "1.png", image: true }, { path: "/b/2.png", name: "2.png", image: true }, { path: "/b/log.txt", name: "log.txt", image: false }];
  c.queues.set(c.addr, [{ id: "q1", text: D.queued, files: [{ path: "/b/2.png", name: "2.png", image: true }] },
    { id: "q2", text: D.queued, failed: c.tk.text.tooBusy, files: [{ path: "/b/1.png", name: "1.png", image: true }] }]);
});
