// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/app-themes.ts, loaded from its source: the slots of a style
// sheet a theme paints, and the tables beside them.
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../shared/src/app-themes.ts');

const light = A.getAppTheme('light-modern');
const dark = A.getAppTheme('dark-modern');

test('the default theme has a name for people', () => {
  assert.equal(A.DEFAULT_THEME_NAME, 'Axiboard (default)');
  assert.equal(A.getAppTheme(A.DEFAULT_THEME_ID), null);
});

test('a literal value on its own is a colour of the plain slot', () => {
  const value = '0 0 4px rgba(0,0,0,.4)';
  const uses = A.scanColors(value);
  assert.deepEqual(uses, [{ start: 8, end: 22, slot: { kind: 'plain', text: 'rgba(0,0,0,.4)' } }]);
  assert.equal(value.slice(uses[0].start, uses[0].end), 'rgba(0,0,0,.4)');
  assert.deepEqual(A.scanColors('color: red'), []);
  // A colon inside the value (a url) does not make it a declaration.
  assert.deepEqual(A.scanColors('0 0 4px #ff0000 url(a:b)'), [{ start: 8, end: 15, slot: { kind: 'plain', text: '#ff0000' } }]);
});

test('the default theme changes no slot', () => {
  const slots = [
    { kind: 'plain', text: '#ff0000' },
    { kind: 'border', text: '#333333' },
    { kind: 'onFill', text: '#ffffff', alpha: 0.5, fill: { color: '#2266ff' } },
    { kind: 'accentDecl', text: '#abcdef' },
    { kind: 'scheme', text: 'dark' },
  ];
  for (const slot of slots) assert.equal(A.slotColor(null, slot), slot.text);
});

test('a theme paints a plain slot, a border, a text on a fill, the accent and the scheme', () => {
  const plain = { kind: 'plain', text: '#ff0000' };
  assert.notEqual(A.slotColor(light, plain), plain.text);
  assert.match(A.slotColor(light, plain), /^#[0-9a-f]{6}$/);
  assert.notEqual(A.slotColor(light, { kind: 'border', text: '#333333' }), '#333333');
  assert.match(A.slotColor(dark, { kind: 'onFill', text: '#ffffff', alpha: 0.5, fill: { color: '#2266ff' } }), /^#[0-9a-f]{6}80$/);
  assert.match(A.slotColor(dark, { kind: 'onFill', text: '#ffffff', alpha: 1, fill: { accent: true } }), /^#[0-9a-f]{6}$/);
  assert.equal(A.slotColor(light, { kind: 'accentDecl', text: '#abcdef' }), A.accentOf(light));
  assert.equal(A.slotColor(light, { kind: 'scheme', text: 'dark' }), 'light');
  assert.equal(A.slotColor(dark, { kind: 'scheme', text: 'dark' }), 'dark');
});

test("the custom properties of a manifest are declarations of the theme's values, one per line", () => {
  const manifest = { '--a': { kind: 'plain', text: '#ff0000' }, '--scheme': { kind: 'scheme', text: 'dark' } };
  assert.equal(A.themeVariables(null, manifest), '--a: #ff0000;\n--scheme: dark;');
  assert.equal(A.themeVariables(light, manifest), `--a: ${A.slotColor(light, manifest['--a'])};\n--scheme: light;`);
  assert.equal(A.themeVariables(light, {}), '');
});

test('the code rules are those of the editor palette, without its colours', () => {
  const rules = A.codeRules();
  const palette = A.editorPalette(light);
  assert.equal(rules.length, palette.rules.length);
  assert.deepEqual(
    rules.map((rule) => rule.tags),
    palette.rules.map((rule) => rule.tags),
  );
  assert.deepEqual(rules[0], { kind: 'keyword', tags: ['keyword', 'operatorKeyword', 'modifier', 'self'] });
  rules[0].tags.push('changed');
  assert.equal(A.codeRules()[0].tags.length, 4);
});

test('a colour that cannot be read is null, in every form it may be written', () => {
  assert.equal(A.parseColor(5), null);
  assert.equal(A.parseColor('rgb(1, 2, x)'), null);
  assert.equal(A.parseColor('rgba(1, 2, 3, x)'), null);
  assert.equal(A.parseColor('rgb(1 2)'), null);
  assert.equal(A.parseColor('hsl(x, 50%, 50%)'), null);
  assert.equal(A.parseColor('hsl(10, 50%, y)'), null);
  assert.equal(A.parseColor('nonsense'), null);
  assert.deepEqual(A.parseColor('rgb(10 20 30 / 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(A.parseColor('hsl(0turn 100 50)'), A.parseColor('hsl(0, 100%, 50%)'));
  assert.deepEqual(A.parseColor('hsl(0.5turn, 100%, 50%)'), A.parseColor('hsl(180deg, 100%, 50%)'));
  assert.deepEqual(A.parseColor('hsl(200grad, 100%, 50%)'), A.parseColor('hsl(180, 100%, 50%)'));
  assert.deepEqual(A.parseColor('#abcd'), { r: 170, g: 187, b: 204, a: 221 / 255 });
  // A number may have an exponent, one alone, and its digits may end or start with the point.
  assert.deepEqual(A.parseColor('rgb(1e2, 1.e1, .5e+1)'), { r: 100, g: 10, b: 5, a: 1 });
  assert.equal(A.parseColor('rgb(1e2e3, 0, 0)'), null);
  assert.equal(A.parseColor('rgb(1ex, 0, 0)'), null);
});

test('the contrast and the readable text colour fall back on plain answers for unreadable colours', () => {
  assert.equal(A.contrastRatio('nonsense', '#ffffff'), 1);
  assert.equal(A.contrastRatio('#ffffff', 'nonsense'), 1);
  assert.equal(A.contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(A.readableOn('nonsense'), '#ffffff');
  assert.equal(A.readableOn('#1d4ed8'), '#ffffff');
  assert.notEqual(A.readableOn('#ffee00'), '#ffffff');
  assert.equal(A.readableOn('#1d4ed880', 'nonsense'), '#ffffff');
});

test('comments, strings and brackets that never close are read to the end of the text', () => {
  assert.deepEqual(A.scanColors('/* open #ff0000'), []);
  assert.deepEqual(A.scanColors('color: red; /* #ff0000'), []);
  assert.deepEqual(A.scanColors('a { color: #ff0000 } b { background: "#00ff00 }'), [{ start: 11, end: 18, slot: { kind: 'plain', text: '#ff0000' } }]);
  assert.deepEqual(A.scanColors('background: linear-gradient(#ff0000, url("a)b")'), [{ start: 28, end: 35, slot: { kind: 'plain', text: '#ff0000' } }]);
  assert.deepEqual(A.scanColors('background: var(--x, #00ff00'), [{ start: 21, end: 28, slot: { kind: 'plain', text: '#00ff00' } }]);
});

test('an accent declaration is read without its !important, and a mix of the accent counts as it', () => {
  const css = '.a { --accent: #ff0000 !important; }';
  const [use] = A.scanColors(css);
  assert.equal(use.slot.kind, 'accentDecl');
  assert.equal(css.slice(use.start, use.end), '#ff0000');
  const bare = A.scanColors(':root { --accent: #00ff00 }');
  assert.deepEqual(
    bare.map((u) => u.slot),
    [{ kind: 'accentDecl', text: '#00ff00 ' }],
  );
  const text = (mix) => A.scanColors(`.b { background: ${mix}; color: #ffffff; }`).map((u) => u.slot.kind);
  assert.ok(text('color-mix(in srgb, var(--accent) 70%, #111111)').includes('onFill'));
  assert.ok(!text('color-mix(in srgb, var(--accent) 30%, #111111)').includes('onFill'));
  assert.ok(!text('color-mix(in srgb, var(--accent) 70%, transparent)').includes('onFill'));
});

test('a declaration may be led by comments, one of which may reach to a later end of a comment', () => {
  const texts = (css) => A.scanColors(css).map((u) => u.slot.text);
  assert.deepEqual(texts('.a { /* one */ color: #ff0000 }'), ['#ff0000']);
  assert.deepEqual(texts('.a { /* one */ ) /* two */ color: #ff0000 }'), ['#ff0000']);
  assert.deepEqual(texts('.a { /* one */ junk }'), []);
  // Only a dark color-scheme has a slot: a light one stays as it is written.
  assert.deepEqual(texts('.a { color-scheme: light; }'), []);
  // The "*/" inside a "/*/" that follows a comment opens one: the first comment reaches to it only when nothing
  // past a later end is declared.
  assert.deepEqual(texts('/*a*//*/ color: #ff0000 */ background: #000000'), ['#000000']);
  assert.deepEqual(texts('/*a*//*/ color: #ff0000'), ['#ff0000']);
  assert.deepEqual(texts('/*a*//*/ : #ff0000'), []);
});

test('an accent declaration keeps the word important that no ! marks', () => {
  const texts = (css) => A.scanColors(css).map((u) => u.slot.text);
  assert.deepEqual(texts(':root { --accent: #00ff00 ! IMPORTANT; }'), ['#00ff00']);
  assert.deepEqual(texts(':root { --accent: #00ff00 important; }'), ['#00ff00 important']);
});

test('a recolor leaves what is not a string as it is', () => {
  const recolor = A.createRecolor(dark);
  assert.equal(recolor.text(5), 5);
  assert.equal(recolor.text(null), null);
  assert.equal(recolor.text('color: #ff0000'), recolor.text('color: #ff0000'));
  assert.equal(recolor.color('transparent'), 'transparent');
  assert.equal(recolor.color('nonsense'), 'nonsense');
});

test('a high contrast theme keeps its contrast border', () => {
  const hc = A.getAppTheme('hc-black');
  assert.equal(hc.type, 'hcDark');
  const regions = A.regionColors(hc);
  assert.equal(typeof regions, 'object');
  assert.equal(A.regionColors(null), null);
  assert.ok(A.createRecolor(A.getAppTheme('hc-light')).color('#cccccc', 'border'));
});

// A theme of the test's own, for what no built-in theme has. The id must be new each time: the module keeps what it made of one.
const madeUp = (id, type, colors, syntax = {}) => ({
  id,
  name: id,
  category: 'test',
  type,
  ansi: [],
  colors: { 'editor.background': '#101010', 'editor.foreground': '#cccccc', ...colors },
  syntax: { function: '#888888', keyword: '#aaaaaa', ...syntax },
});

test('a theme of greys only takes its keyword colour as the accent', () => {
  assert.equal(A.accentOf(madeUp('test-greys', 'dark', {})), '#aaaaaa');
});

test('a high contrast theme with no contrast border draws borders in its focus colour', () => {
  const theme = madeUp('test-hc-focus', 'hcDark', { focusBorder: '#ff8800' });
  assert.equal(A.createRecolor(theme).color('#333333', 'borderColor'), '#ff8800');
});

test('a background no colour reads well on gets the plainest text there is', () => {
  const recolor = A.createRecolor(madeUp('test-mid-grey', 'hcDark', { 'editor.background': '#777777' }));
  assert.equal(recolor.color('rgba(255, 255, 255, 0.5)'), 'rgb(255, 255, 255)');
});

test('a theme with a colour that is none is refused', () => {
  const theme = madeUp('test-broken', 'dark', { 'editor.foreground': 'no colour' });
  assert.throws(() => A.editorPalette(theme), /^Error: Not a colour: no colour$/);
});

test('a rule that applies a tag which is no modifier is refused', () => {
  assert.throws(() => A.lezerTags(['name(string)'], { name: 'a tag', string: 'another' }), /^TypeError: Not a modifier of tags: name\(string\)$/);
});
