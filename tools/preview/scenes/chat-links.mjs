import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { both, text as catalog, modImp, measuredScene } from "./kit.mjs";
import { chatView } from "./chat.mjs";
import { settings, SET } from "./settings.mjs";

const D = catalog("chat-links");
const { BROWSERS } = await modImp("patchbay-chat", "browser-list.js");
const { linksIn } = await modImp("patchbay-chat", "links.js");
const WIDTH = 760, SIZE = { width: WIDTH, height: 520, bg: (tk) => tk.color.panel, measure: "m0-" };
const NAMED_ROW = { top: 75, bottom: 111 }, BARE_ROW = { top: 243, bottom: 279 };

const APPS = { safari: ["Safari", "AppIconUpdated"], dia: ["Dia", "AppIcon"], chrome: ["Google Chrome", "app"], arc: ["Arc", "AppIcon"], yandex: ["Yandex", "app"] };
const ICON_PX = "48", folder = mkdtempSync(join(tmpdir(), "patchbay-browsers-"));

function iconOf(key) {
  const [app, file] = APPS[key], from = `/Applications/${app}.app/Contents/Resources/${file}.icns`, to = join(folder, `${key}.png`);
  if (!existsSync(from)) return null;
  execFileSync("/usr/bin/sips", ["-s", "format", "png", "-Z", ICON_PX, from, "--out", to], { stdio: "ignore" });
  return to;
}
const installed = BROWSERS.map((b) => ({ ...b, icon: iconOf(b.key) }));

function scene(state, edit = () => {}) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "idle", width: WIDTH }), at = c.conv.items[0].at ?? 0;
    c.conv.items = [{ kind: "user", id: "u1", text: D.ask, at }, { kind: "agent", id: "a2", text: D[state], at: at + 4000 }];
    c.linkBrowsers = () => installed.filter((b) => c.tk.links.includes(b.key));
    edit(c);
    return c;
  });
  both(`ChatLinks_${state}`, SIZE, (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}

const over = (c, text, place) => {
  const [{ url, shown }] = linksIn(text), row = c.rows().find((r) => r.kind === "files").id;
  c.linkTip = { url, shown, row, from: 0, ...place, offset: 0, open: true };
  return url;
};

scene("named");
scene("hover", (c) => over(c, D.hover, NAMED_ROW));
scene("bare", (c) => { c.copied = `link:${over(c, D.bare, BARE_ROW)}`; });

both("settings-chat_links", SET, (tk) => ({ build: () => settings(tk, "chat", { ctxOpts: { browsers: installed } }) }));
