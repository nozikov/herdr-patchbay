#!/usr/bin/env node
import './hooks.mjs';
import { mock } from 'node:test';
import { counts, installLocalStorage, resetWorld, sharedKeys, world } from './host.mjs';
import { stage } from './stage.mjs';
import { NOW, quietSessions, sessionsAtWork } from './world.mjs';

const SECOND = 1000;
const WARM_UP_SECONDS = 60;
const MEASURED_SECONDS = 300;
const DEFAULT_SESSIONS = 30;

mock.timers.enable({ apis: ['Date'], now: NOW });
installLocalStorage();

const PATCHBAY = 'patchbay', TABS = 'patchbay-tabs', CHAT = 'patchbay-chat', PANE = 'patchbay-pane', FILES = 'patchbay-files', PORTS = 'patchbay-ports', DISK = 'patchbay-disk';

const classes = {
  [PATCHBAY]: (await import('../../mods/patchbay/main.js')).default,
  [TABS]: (await import('../../mods/patchbay-tabs/main.js')).default,
  [PANE]: (await import('../../mods/patchbay-pane/main.js')).default,
  [CHAT]: (await import('../../mods/patchbay-chat/main.js')).default,
  [FILES]: (await import('../../mods/patchbay-files/main.js')).default,
  [PORTS]: (await import('../../mods/patchbay-ports/main.js')).default,
  [DISK]: (await import('../../mods/patchbay-disk/main.js')).default,
  'patchbay-notices': (await import('../../mods/patchbay-notices/main.js')).default,
  'patchbay-code': (await import('../../mods/patchbay-code/main.js')).default,
  'patchbay-models': (await import('../../mods/patchbay-models/main.js')).default,
};

const VIEWS_OF_THE_LAYOUT = [
  [PATCHBAY, { role: 'brand' }, `${PATCHBAY}/brand`],
  [PATCHBAY, { role: 'sidebar' }, `${PATCHBAY}/sidebar`],
  [TABS, {}, `${TABS}/bar`],
  [PATCHBAY, { role: 'keys' }, `${PATCHBAY}/keys`],
  [PANE, { pane: 'pane-0' }, PANE],
  [CHAT, {}, `${CHAT}/chat`],
  [FILES, {}, FILES],
  [CHAT, { side: true }, `${CHAT}/side`],
  [TABS, { status: true }, `${TABS}/status`],
  [PORTS, {}, PORTS],
  [DISK, {}, DISK],
  [TABS, { stripe: true }, `${TABS}/stripe`],
];

const AT_WORK = 'at-work';
const atWork = process.argv[2] === AT_WORK;
const sessions = atWork ? sessionsAtWork.count : Number(process.argv[2] ?? DEFAULT_SESSIONS);
resetWorld(atWork ? sessionsAtWork.world() : quietSessions(sessions));
const { raise, advance, views } = stage(classes);
for (const [mod, props, owner] of VIEWS_OF_THE_LAYOUT) raise(mod, props, owner);
await advance(WARM_UP_SECONDS * SECOND);
world.counting = true;
if (atWork) {
  await advance(sessionsAtWork.turnAfter);
  sessionsAtWork.turn();
  await advance(MEASURED_SECONDS * SECOND - sessionsAtWork.turnAfter);
} else await advance(MEASURED_SECONDS * SECOND);

const sorted = (entries) => Object.fromEntries([...entries].sort(([a], [b]) => a.localeCompare(b)));
process.stdout.write(`${JSON.stringify({
  sessions, seconds: MEASURED_SECONDS, counts: sorted(counts), sharedBytes: sorted(sharedKeys.bytes),
  keysRead: [...sharedKeys.read].sort(), keysWritten: [...sharedKeys.written].sort(), failures: world.failures,
  views: views.map((view) => view.owner),
}, null, 1)}\n`);
