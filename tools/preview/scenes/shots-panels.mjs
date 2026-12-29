import { text, handlers, imp, modImp, NOW } from "./kit.mjs";
import { EN, DARK, CODE, CONFIG, SESSIONS, shot } from "./shots-kit.mjs";

const TX = text("shots-panels");
const { diskView, diskHeight, WIDTH } = await modImp("patchbay-disk", "ui/disk.js");
const { diskModel } = await modImp("patchbay-disk", "lib/model.js");
const { portsView } = await modImp("patchbay-ports", "ui/ports.js");
const { popupModel, popupHeight, SIZE } = await modImp("patchbay-ports", "lib/model.js");
const { glyphOf } = await imp("lib/glyph.js");
const KB_IN_GB = 1024 * 1024;

const copies = TX.disk.copies.map(([project, name, gb, verdict]) => ({ id: name, kind: "copy", group: project, title: project, name, kb: gb * KB_IN_GB, verdict }));
const small = Array.from({ length: TX.disk.small }, (_, i) => ({ ...copies[0], id: `small-${i}`, kb: KB_IN_GB / 8, verdict: { why: "asleep" } }));
const room = { totalKb: TX.disk.totalGb * KB_IN_GB, freeKb: TX.disk.freeGb * KB_IN_GB };
const disk = diskModel({ items: [...copies, ...small], listed: true, space: room });
shot("disk", { width: WIDTH, height: diskHeight(disk, DARK.size), bg: DARK.color.side }, () => diskView(disk, DARK, EN, handlers(), { now: NOW }));

const FIRST_PID = 40000, SHELL_PID = 30000, APP_PID = 50000;
const owned = TX.ports.groups.map((group, at) => ({ ...group, at, session: SESSIONS.find((s) => s.name === group.session) }));
const hueOf = (world) => CONFIG.worlds.find((w) => w.id === world).hue;
const tabs = Object.fromEntries(owned.map(({ session: s }) => [s.tab, { name: s.name, state: s.state, glyph: glyphOf(s.program), hue: hueOf(s.worldId) }]));
const terminals = owned.map(({ session: s, at }) => ({ address: s.id, title: s.name, labels: { "herdr.tab": s.tab }, program: { agent: true },
  foreground: { pid: SHELL_PID + at, cwd: `${CODE}/${s.projectId}` } }));
const own = owned.flatMap(({ session, at, rows }) => rows.map(([port, what]) => ({ pid: FIRST_PID + at, port, what, command: what, owner: { kind: "session", tab: session.tab } })));
const agents = TX.ports.agents.map(([port, name], i) => ({ pid: APP_PID + i, port, what: name, command: name, name, owner: { kind: "agent", name, tab: owned[i].session.tab } }));
const apps = TX.ports.apps.map(([port, name], i) => ({ pid: APP_PID + 100 + i, port, what: name, command: name, owner: { kind: "app", name } }));
const over = `${FIRST_PID}:${own[0].port}`;
const ports = popupModel({ ports: [...own, ...agents, ...apps], tabs, worlds: CONFIG.worlds, terminals, over });
shot("ports", { width: SIZE.width, height: popupHeight(ports, DARK.size), bg: DARK.color.side, hover: [`pb-port-${over}`] },
  () => portsView(ports, DARK, EN, handlers()));
