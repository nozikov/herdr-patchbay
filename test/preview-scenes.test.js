import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

await import('../tools/preview/hooks.mjs');
const { scenes } = await import('../tools/preview/scenes.mjs');
await import('../tools/preview/scenes-chat-states.mjs');

const SCENE_KEYS = new Set(['name', 'width', 'build', 'height', 'maxHeight', 'bg', 'backdrop', 'hover', 'measure', 'density',
  'estimate', 'about', 'note']);

test('a scene is { name: <screen>-<state>-<theme>, width, build } with optional height (some scenes have none), maxHeight, bg, backdrop, hover, measure, density, estimate, about, note', () => {
  assert.ok(scenes.length > 100);
  for (const s of scenes) {
    assert.match(s.name, /^[A-Za-z][^\s]*-(dark|light|neutral)$/, s.name);
    assert.equal(typeof s.width, 'number', s.name);
    assert.equal(typeof s.build, 'function', s.name);
    for (const k of Object.keys(s)) assert.ok(SCENE_KEYS.has(k), `${s.name}: ${k}`);
    if ('height' in s && s.height !== undefined) assert.equal(typeof s.height, 'number', s.name);
  }
  assert.ok(scenes.some((s) => s.height === undefined));
});

test('the kit pins Date.now to NOW and it does not tick; every part\'s first import from the scene parts is the kit', async () => {
  const { NOW } = await import('../tools/preview/scenes/kit.mjs');
  assert.equal(Date.now(), NOW);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(Date.now(), NOW);
  const dir = new URL('../tools/preview/scenes/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs') && n !== 'kit.mjs')) {
    const firstLocal = readFileSync(new URL(f, dir), 'utf8').match(/from "\.\/([^"]+)"/);
    assert.equal(firstLocal?.[1], 'kit.mjs', `${f}: its first import from the scene parts is not the kit`);
  }
});

const findNode = (node, id) => (node.id === id ? node : (node.kids ?? []).map((k) => findNode(k, id)).find(Boolean) ?? null);

const textsOf = (node) => [node.text, ...(node.kids ?? []).flatMap((k) => (typeof k === 'object' && k ? textsOf(k) : []))].filter((x) => typeof x === 'string');
const drawn = async (name) => {
  const { nodeOf } = await import('../tools/preview/dom-stub.mjs');
  const scene = scenes.find((s) => s.name === name);
  assert.ok(scene, name);
  return [].concat(scene.build()).map((e) => nodeOf(e));
};

test('the variables scenes draw their states: the no-secret line under the form and the copied mark on the first row, in every theme', async () => {
  const { tr } = await import('../tools/preview/scenes/kit.mjs');
  for (const theme of ['dark', 'light', 'neutral']) {
    const form = await drawn(`settings-secrets_varsNoSecret-${theme}`);
    assert.ok(form.flatMap(textsOf).includes(tr('settings.secrets.vars.err.noSecret')), theme);
    const copied = await drawn(`settings-secrets_varsCopied-${theme}`);
    const icon = (id) => findNode({ kids: copied }, id).kids[0].extra.path;
    assert.match(icon('pb-sec-var-0-copy'), /\/check\.svg$/, `${theme}: the copied row draws the check`);
    assert.match(icon('pb-sec-var-1-copy'), /\/copy\.svg$/, theme);
  }
});
