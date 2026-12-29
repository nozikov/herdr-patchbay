import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, realpathSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import * as stub from '../tools/preview/dom-stub.mjs';

const {
  H, METHODS, TextView, Editor, EditorState, Input, InputState, Textarea, TextareaState, REPO, Scrollbar,
  div, h_flex, v_flex, svg, image, toHtml, h_virtual_list, v_virtual_list, resetHost, assetFile, nodeOf, pageCss, LINE_HEIGHT,
  VirtualListScrollHandle, makeCx, readTextFile, writeTextFile,
} = stub;

const EXPORTS = [
  'Editor', 'EditorState', 'H', 'Input', 'InputState', 'LINE_HEIGHT', 'METHODS', 'NumberInput', 'Popup', 'REPO', 'ScrollHandle',
  'Scrollbar', 'TextView', 'Textarea', 'TextareaState', 'View', 'VirtualListScrollHandle', 'agents', 'appHome',
  'assetFile', 'closeOverlay', 'commands', 'div', 'exec', 'focused', 'fonts', 'h_flex', 'h_virtual_list', 'hc', 'home',
  'image', 'keys', 'knownAgents', 'layout', 'layouts', 'machines', 'makeCx', 'markdownHtml', 'nextCommand', 'nodeOf',
  'notify', 'openOverlay', 'pageCss', 'panes', 'pickFiles', 'pickFolder', 'placement', 'playSound', 'props', 'readTextFile',
  'resetHost', 'run', 'setAgentOrder', 'setShared', 'settings', 'shared', 'spaces', 'svg', 'terminals', 'theme',
  'themes', 'toHtml', 'v_flex', 'v_virtual_list', 'watchFolder', 'window', 'writeTextFile',
];

test('dom-stub exports exactly the names the mods import through the hooks', () => {
  assert.deepEqual(Object.keys(stub).sort(), [...EXPORTS].sort());
});

test('toHtml: a flex row centres its items, a flex column stacks them, a text child is a leaf span', () => {
  assert.equal(toHtml(h_flex().child('a')),
    '<div class="n k-div" style="display:flex;flex-direction:row;align-items:center"><span class="t">a</span></div>');
  assert.equal(toHtml(v_flex().child('a').child(div().child('b'))),
    '<div class="n k-div" style="display:flex;flex-direction:column"><span class="t">a</span>'
    + '<div class="n k-div" style=""><span class="t">b</span></div></div>');
});

test("toHtml: a Tailwind-scale name is N × 4 px (a quarter of GPUI's 16 px rem), _px 1 px, _full, _auto, _a_b a fraction; size sets both sides", () => {
  assert.equal(toHtml(div().size(16)), '<div class="n k-div" style="width:16px;height:16px"></div>');
  assert.equal(toHtml(div().px(3)), '<div class="n k-div" style="padding-left:3px;padding-right:3px"></div>');
  assert.equal(toHtml(div().p_2().gap_1().w_1_2().px_px()),
    '<div class="n k-div" style="padding-top:8px;padding-right:1px;padding-bottom:8px;padding-left:1px;gap:4px;width:50%"></div>');
  assert.equal(toHtml(div().p_2().gap_1().w_1_2().h_full().w_auto().mt_0p5()),
    '<div class="n k-div" style="padding-top:8px;padding-right:8px;padding-bottom:8px;padding-left:8px;gap:4px;'
    + 'width:auto;height:100%;margin-top:2px"></div>');
  assert.equal(toHtml(div().h_full().w_px()), '<div class="n k-div" style="height:100%;width:1px"></div>');
});

test("toHtml: rounded_full rounds all four corners; truncate puts the ellipsis on the text leaf (GPUI inherits text_overflow, CSS does not)", () => {
  assert.equal(toHtml(div().rounded_full()),
    '<div class="n k-div" style="border-top-left-radius:9999px;border-top-right-radius:9999px;'
    + 'border-bottom-right-radius:9999px;border-bottom-left-radius:9999px"></div>');
  assert.equal(toHtml(div().truncate().child('long')),
    '<div class="n k-div" style="overflow:hidden;white-space:pre"><span class="t" '
    + 'style="overflow:hidden;text-overflow:ellipsis;min-width:0">long</span></div>');
});

test('toHtml: a hover style applies only for the ids in opts.hover', () => {
  const tree = () => div().id('x').bg('red').hover((s) => s.bg('blue'));
  assert.equal(toHtml(tree()), '<div class="n k-div" data-id="x" style="background:red"></div>');
  assert.equal(toHtml(tree(), { hover: ['x'] }), '<div class="n k-div" data-id="x" style="background:blue"></div>');
});

test('toHtml: an svg is a mask of the file, painted in the text colour', () => {
  const path = 'mods/patchbay/icons/gear.svg';
  const m = `url("data:image/svg+xml;base64,${readFileSync(assetFile(path)).toString('base64')}")`.replace(/"/g, '&quot;');
  assert.equal(toHtml(svg(path)),
    `<div class="n k-svg" style="background-color:currentColor;-webkit-mask:${m} center / 100% 100% no-repeat;`
    + `mask:${m} center / 100% 100% no-repeat"></div>`);
});

test('toHtml: an Input shows its value, or its placeholder dimmed', () => {
  const inner = (cls, text) => `<div class="n k-input" style="display:flex;align-items:center;overflow:hidden">`
    + `<span class="${cls}" style="white-space:pre;overflow:hidden;text-overflow:clip;min-width:0;flex:1 1 0%">${text}</span></div>`;
  assert.equal(toHtml(Input.new(InputState.new({ value: 'hi' }))), inner('t', 'hi'));
  assert.equal(toHtml(Input.new(InputState.new({ placeholder: 'ph' }))), inner('t ph', 'ph'));
});

test('toHtml: a Textarea with set_rows gets a minimum height of that many lines', () => {
  const state = TextareaState.new({ value: 'a\nb' });
  state.set_rows(3);
  assert.equal(toHtml(Textarea.new(state)),
    '<div class="n k-textarea" style="overflow:hidden;min-height:calc(3 * 1lh)"><span class="t" '
    + 'style="white-space:pre-wrap;min-width:0;flex:1 1 0%">a\nb</span></div>');
});

test('toHtml: TextView.markdown and Editor', () => {
  assert.equal(toHtml(TextView.markdown('m', '# hi')),
    '<div class="n k-markdown md" data-id="m" style=""><h1 class="mdh">hi</h1></div>');
  const plain = toHtml(Editor.new(EditorState.new({ value: 'x<y', line_numbers: false })));
  assert.match(plain, /^<div class="n k-editor" style="overflow:hidden"><div style="font-family:[^"]*JetBrains Mono[^"]*;font-size:12px;line-height:18px/);
  assert.match(plain, /<div style="display:flex;white-space:pre;min-height:18px"><span>x&lt;y<\/span><\/div>/);
});

test('toHtml: an Editor draws the line numbers Herdr shows by default, and roughly colours code by its syntax map', () => {
  const html = toHtml(Editor.new(EditorState.new({ value: 'return "a";\nfoo(1)', language: 'java',
    syntax: { keyword: '#k', string: '#s', function: '#f', number: '#n' } })));
  assert.match(html, />1<\/span>/);
  assert.match(html, />2<\/span>/);
  assert.match(html, /<span style="color:#k">return<\/span>/);
  assert.match(html, /<span style="color:#s">&quot;a&quot;<\/span>|<span style="color:#s">"a"<\/span>/);
  assert.match(html, /<span style="color:#f">foo<\/span>/);
  assert.match(html, /<span style="color:#n">1<\/span>/);
});

test('toHtml: a markdown Editor keeps its text uncoloured', () => {
  const html = toHtml(Editor.new(EditorState.new({ value: 'return', language: 'md', syntax: { keyword: '#k' } })));
  assert.doesNotMatch(html, /#k/);
});

test('a virtual list is drawn whole: each item in a box of its size, an array per item or one size for all', () => {
  const items = () => [div().child('a'), div().child('b')];
  const box = (side, px, t) => `<div class="n k-div" style="flex:none;${side}:${px}px"><div class="n k-div" style=""><span class="t">${t}</span></div></div>`;
  assert.equal(toHtml(v_virtual_list('vl', 2, [10, 20], 'k', items)),
    `<div class="n k-div" data-id="vl" style="display:flex;flex-direction:column;overflow:hidden">${box('height', 10, 'a')}${box('height', 20, 'b')}</div>`);
  assert.equal(toHtml(h_virtual_list('vh', 2, 30, 'k', items)),
    `<div class="n k-div" data-id="vh" style="display:flex;flex-direction:row;overflow:hidden">${box('width', 30, 'a')}${box('width', 30, 'b')}</div>`);
});

test('a method gpui-kit.d.ts does not declare throws; one it declares without a mapping throws too', () => {
  assert.throws(() => div().no_such_method_xx(), /gpui-kit has no element method/);
  const unmapped = [...METHODS].find((m) => {
    try { div()[m](); return false; } catch (e) { return /has no mapping/.test(e.message); }
  });
  assert.ok(unmapped, 'some declared method has no mapping');
  assert.throws(() => div()[unmapped](), /has no mapping/);
});

test('children wants an array', () => {
  assert.throws(() => div().children('x'), /children wants an array/);
});

test('resetHost empties the props, sizes the window 1440 x 900, and takes overrides', () => {
  resetHost();
  assert.deepEqual(H.props, {});
  assert.deepEqual(H.window, { width: 1440, height: 900 });
  resetHost({ home: '/h' });
  assert.equal(H.home, '/h');
  assert.deepEqual(H.window, { width: 1440, height: 900 });
  resetHost({ stray: 1 });
  resetHost();
  assert.equal(H.home, '/Users/me');
  assert.equal('stray' in H, false);
});

test('toHtml: an image is a contained background of the file, its mime type from the extension', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-image-'));
  const bg = (name, mime) => {
    const file = join(dir, name);
    writeFileSync(file, name);
    const data = Buffer.from(name).toString('base64');
    assert.equal(toHtml(image(file)),
      `<div class="n k-image" style="background:url(&quot;data:${mime};base64,${data}&quot;) center / contain no-repeat"></div>`);
  };
  bg('a.svg', 'image/svg+xml');
  bg('a.png', 'image/png');
  bg('a.jpg', 'image/jpeg');
  bg('a.gif', 'image/jpeg');
});

test('loading dom-stub gives a localStorage in memory (Herdr gives each mod copy one): it keeps strings, and nothing outlives the process', () => {
  localStorage.setItem('pb-k', 7);
  assert.equal(localStorage.getItem('pb-k'), '7');
  assert.equal(localStorage.getItem('pb-none'), null);
  localStorage.removeItem('pb-k');
  assert.equal(localStorage.getItem('pb-k'), null);
  localStorage.setItem('pb-k', 'v');
  localStorage.clear();
  assert.equal(localStorage.getItem('pb-k'), null);
  const stubUrl = new URL('../tools/preview/dom-stub.mjs', import.meta.url).href;
  const inChild = (code) => execFileSync(process.execPath, ['--input-type=module', '-e',
    `await import(${JSON.stringify(stubUrl)}); ${code}`], { encoding: 'utf8' });
  assert.equal(inChild("localStorage.setItem('pb-kept', 'x'); process.stdout.write(localStorage.getItem('pb-kept'));"), 'x');
  assert.equal(inChild("process.stdout.write(String(localStorage.getItem('pb-kept')));"), 'null');
});

test('nodeOf gives the tree node of an element, null for anything else', () => {
  const n = nodeOf(div().id('q').child('x'));
  assert.equal(n.kind, 'div');
  assert.equal(n.id, 'q');
  assert.deepEqual(n.kids, [{ text: 'x' }]);
  assert.equal(nodeOf(null), null);
  assert.equal(nodeOf({}), null);
});

test("pageCss: the Inter faces from the font folder, GPUI's TextStyle default line height (phi, 1.618), the mono font for code", () => {
  assert.equal(LINE_HEIGHT, 1.618);
  const css = pageCss('/f');
  assert.ok(css.startsWith('@font-face{font-family:"Inter";font-weight:400;src:url("/f/Inter-Regular.ttf") format("truetype")}'));
  assert.ok(css.includes('src:url("/f/Inter-SemiBold.ttf")'));
  assert.ok(css.includes(`line-height:${LINE_HEIGHT};`));
  assert.ok(css.includes('.md code.mdc{font-family:"JetBrains Mono", "JetBrainsMono Nerd Font Mono"'));
  assert.equal(css.split('\n').length, 16);
});

test("GPUI's defaults: div() is display:block (no style of its own), flex_1 is 1 1 0%, flex_none is none (0 0 auto)", () => {
  assert.equal(toHtml(div()), '<div class="n k-div" style=""></div>');
  assert.ok(pageCss('/f').includes('.n{box-sizing:border-box;border:0 solid transparent;display:block;'));
  assert.equal(toHtml(div().flex_1()), '<div class="n k-div" style="flex:1 1 0%"></div>');
  assert.equal(toHtml(div().flex_none()), '<div class="n k-div" style="flex:none"></div>');
});

test('a scroll handle remembers scroll_to_bottom: the box that tracks it shows its end, the start clipped', () => {
  const handle = VirtualListScrollHandle.new();
  assert.equal(toHtml(div().track_scroll(handle)), '<div class="n k-div" style=""></div>');
  handle.scroll_to_bottom();
  assert.equal(toHtml(div().track_scroll(handle)), '<div class="n k-div" style="justify-content:flex-end"></div>');
});

test('a scroll area draws no bar in the pictures: overflow_*_scroll is hidden and a Scrollbar is display:none', () => {
  assert.equal(toHtml(div().overflow_y_scroll()), '<div class="n k-div" style="overflow-y:hidden;overflow-x:hidden"></div>');
  assert.equal(toHtml(div().overflow_x_scrollbar()), '<div class="n k-div" style="overflow-x:hidden;overflow-y:hidden"></div>');
  assert.equal(toHtml(div().overflow_scroll()), '<div class="n k-div" style="overflow:hidden"></div>');
  for (const bar of [Scrollbar.new(), Scrollbar.vertical(), Scrollbar.horizontal()]) {
    assert.equal(toHtml(bar), '<div class="n k-div" style="display:none"></div>');
  }
});

test('a method with no visual meaning (a handler, a tooltip, focus) is accepted and draws nothing', () => {
  assert.equal(toHtml(div().on_click(() => {}).tooltip('t').track_focus({}).cursor_pointer()), '<div class="n k-div" style=""></div>');
});

test('makeCx: notify does nothing, spawn and timers never run their callbacks, an unknown member answers null', () => {
  const cx = makeCx();
  let ran = false;
  const mark = () => { ran = true; };
  cx.notify();
  cx.spawn(mark);
  cx.timer.after(0, mark);
  cx.timer.every(0, mark);
  cx.timer.once(mark);
  assert.equal(ran, false);
  assert.equal(cx.no_such_member(), null);
  assert.equal(cx.focus_handle().is_focused(), false);
});

test('the host reads files from the scene (H.files) and never writes one', async () => {
  resetHost({ files: { '/a.txt': 'kept' } });
  assert.equal(await readTextFile('/a.txt'), 'kept');
  assert.equal(await readTextFile('/none'), null);
  assert.equal(await writeTextFile('/a.txt', 'new'), null);
  assert.equal(await readTextFile('/a.txt'), 'kept');
  assert.equal(await writeTextFile('/b.txt', 'x'), null);
  assert.equal(await readTextFile('/b.txt'), null);
  resetHost();
});

test("assetFile reads a path as Herdr does: this checkout's mods first, then the installed app home; in neither it throws naming both", () => {
  assert.equal(assetFile('mods/patchbay/icons/gear.svg'), join(REPO, 'mods/patchbay/icons/gear.svg'));
  assert.throws(() => assetFile('mods/none/icons/none.svg'), (e) => e.message.includes(REPO) && /\.config\/herdr-app/.test(e.message));
});

test('assetFile falls back to the installed app home (~/.config/herdr-app) for a path the checkout does not have (the d.ts the module reads at load is in that home too, as on a fresh clone)', () => {
  const home = mkdtempSync(join(tmpdir(), 'pb-home-'));
  const icon = join(home, '.config/herdr-app/mods/pb-elsewhere/x.svg');
  mkdirSync(dirname(icon), { recursive: true });
  writeFileSync(icon, '<svg/>');
  writeFileSync(join(home, '.config/herdr-app/gpui-kit.d.ts'), 'interface Element {\n  div(): Element;\n}\n');
  const assets = new URL('../tools/preview/dom/assets.mjs', import.meta.url).href;
  const found = execFileSync(process.execPath, ['--input-type=module', '-e',
    `const { assetFile } = await import(${JSON.stringify(assets)}); process.stdout.write(assetFile('mods/pb-elsewhere/x.svg'));`],
  { encoding: 'utf8', env: { ...process.env, HOME: home } });
  assert.equal(realpathSync(found), realpathSync(icon));
});

test('a tree node is one of eight kinds: div, svg, image, input, textarea, markdown, html, editor', () => {
  const kinds = [div(), svg('mods/patchbay/icons/gear.svg'), image('x.png'), Input.new(InputState.new()),
    Textarea.new(TextareaState.new()), TextView.markdown('m', ''), TextView.html('h', ''), Editor.new(EditorState.new()),
    h_flex(), v_flex(), v_virtual_list('v', 0, 1, 'k', () => [])].map((el) => nodeOf(el).kind);
  assert.deepEqual([...new Set(kinds)], ['div', 'svg', 'image', 'input', 'textarea', 'markdown', 'html', 'editor']);
});
