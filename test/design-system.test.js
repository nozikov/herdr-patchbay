import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'pb-design-system-'));
let report = '';
before(() => { report = execFileSync(process.execPath, ['tools/preview/design-system.mjs', out], { encoding: 'utf8' }); });
after(() => rmSync(out, { recursive: true, force: true }));
const project = (path) => readFileSync(join(out, 'project', path), 'utf8');

test('the cards of the first screens are kept after the session glyphs were added', () => {
  assert.doesNotMatch(report, /skipped|no scene/);
  for (const name of ['AgentSessions', 'RowMore', 'SessionChildren']) {
    const html = readFileSync(join(out, 'project/components', name, 'preview.html'), 'utf8');
    assert.ok(html.length <= 250000, name);
    assert.match(html, /pb-stage/);
  }
});

test('the chat cards are accepted, not proposals: they sit in the chat group with a description', () => {
  for (const name of ['ChatAnswer', 'ChatStop', 'ChatQueueRows', 'ChatQueueEdit', 'ChatQuote', 'ChatInfoLine', 'ChatSteps', 'ChatNew',
    'ChatNav', 'ChatFar', 'ChatFind', 'ChatAgentPictures', 'ChatDiagram', 'ChatCode']) {
    const html = readFileSync(join(out, 'project/components', name, 'preview.html'), 'utf8');
    assert.match(html, /^<!-- @dsCard group="Чат" /, name);
    assert.ok(html.length <= 250000, name);
    assert.ok(readFileSync(join(out, 'project/components', name, 'README.md'), 'utf8').trim().length > 40, name);
  }
});

test("the chat's own icons take the chat- prefix, and a drawing the sidebar already has is not repeated", () => {
  for (const f of ['stop', 'quote', 'wrap', 'eye', 'search', 'globe', 'pencil', 'play', 'list', 'brain', 'image']) {
    assert.ok(existsSync(join(out, 'project/assets/Icons', `chat-${f}.svg`)), f);
  }
  assert.ok(!existsSync(join(out, 'project/assets/Icons/chat-check.svg')), 'the same drawing is not repeated');
});

test("the artifact's detailed rules are docs/design-system.md itself under its own heading, so the two never say different things", () => {
  const doc = readFileSync('docs/design-system.md', 'utf8');
  assert.equal(project('rules.md'), doc.replace(/^# .*$/m, '# Подробные правила'));
});

test("the chat's icons go beside the sidebar's as chat-<name>.svg, since some names (pencil, search, x) have another drawing; a byte-identical one is not repeated", () => {
  for (const name of ['pencil', 'search', 'x']) {
    const chat = readFileSync(join(out, 'project/assets/Icons', `chat-${name}.svg`));
    assert.ok(!chat.equals(readFileSync(`mods/patchbay/icons/${name}.svg`)), name);
    assert.ok(chat.equals(readFileSync(`mods/patchbay-chat/icons/${name}.svg`)), name);
  }
  assert.ok(readFileSync('mods/patchbay-chat/icons/check.svg').equals(readFileSync('mods/patchbay/icons/check.svg')));
  assert.ok(!existsSync(join(out, 'project/assets/Icons/chat-check.svg')));
});

test("every card's component is an ASCII identifier: it names the card's folder in the artifact", () => {
  const components = readdirSync(join(out, 'project/components'), { withFileTypes: true }).filter((d) => d.isDirectory());
  assert.ok(components.length > 40);
  for (const d of components) assert.match(d.name, /^[A-Za-z][A-Za-z0-9]*$/);
});

test("the cover keeps its @dsCard height header, which the artifact reads to size the card", () => {
  const cover = project('components/Cover/preview.html');
  assert.equal(cover, `<!-- @dsCard height=288 -->\n${readFileSync('tools/preview/design-system/cover.html', 'utf8')}`);
  assert.match(cover, /\.cv\{position:relative;width:960px;height:288px;/);
});

test("bundle.css carries every non-font rule of the preview's page CSS (GPUI's defaults), scoped to a card's frame .pb", async () => {
  const { pageCss } = await import('../tools/preview/dom-stub.mjs');
  const bundle = project('components/bundle.css');
  const rules = pageCss('fonts').split('\n').slice(2).flatMap((line) => line.split(/(?<=\})/)).filter(Boolean);
  const scoped = (rule) => rule.replace(/^[^{]+/, (selectors) => selectors.split(',').map((x) => `.pb ${x}`).join(','));
  const own = rules.filter((rule) => !rule.includes('font-family'));
  assert.ok(own.length >= 12);
  for (const rule of own) assert.ok(bundle.includes(scoped(rule)), rule);
});

import { compactMasks } from '../tools/preview/card-masks.mjs';
test('compactMasks hoists each mask URL a card repeats (both CSS spellings, many rows) into one stage-local variable, losslessly', () => {
  const a = 'url(&quot;data:image/svg+xml;base64,PHN2Zz4=&quot;)';
  const b = 'url(&quot;data:image/svg+xml;base64,PHBhdGg+&quot;)';
  const body = `mask:${a};-webkit-mask:${a};mask:${b};color:var(--run);mask:url(external.svg)`;
  const compact = compactMasks(body);
  const urls = new Map(compact.style.split(/;(?=--pb-mask-)/).map(s => { const i=s.indexOf(':'); return [s.slice(0,i),s.slice(i+1)]; }));
  assert.equal(urls.size, 2);
  assert.equal(compact.html.replace(/var\((--pb-mask-\d+)\)/g, (_, name) => urls.get(name)), body);
  assert.equal(compactMasks(`mask:${b}`).style, `--pb-mask-0:${b}`);
});
