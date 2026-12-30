// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app themes paint the app's style sheets the same, whatever the engine
// inside createRecolor becomes: test/fixtures/css-frozen holds copies of the
// 14 sheets app-theme.js recolours (every sheet of public/ but its own
// app-theme.css and app-font.css), taken once so later fixes to the real
// sheets never make the golden stale, and test/fixtures/recolor-golden.json
// the sha256 of createRecolor(theme).text(sheet) for every theme and the
// default. Write it again (only when the painting changes on purpose) with:
//
//   RECOLOR_GOLDEN_UPDATE=1 node --test test/recolor-golden.test.js

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const paths = require('../testing/paths');
const AppThemes = require(paths.file('public/app-themes'));

const FROZEN = path.join(__dirname, 'fixtures', 'css-frozen');
const GOLDEN = path.join(__dirname, 'fixtures', 'recolor-golden.json');

function current() {
  const sheets = fs
    .readdirSync(FROZEN)
    .filter((f) => f.endsWith('.css'))
    .sort();
  const ids = [
    AppThemes.DEFAULT_THEME_ID,
    ...AppThemes.listAppThemes()
      .map((t) => t.id)
      .filter((id) => id !== AppThemes.DEFAULT_THEME_ID),
  ];
  const out = {};
  for (const id of ids) {
    const recolor = AppThemes.createRecolor(AppThemes.getAppTheme(id));
    out[id] = {};
    for (const sheet of sheets) {
      const text = recolor.text(fs.readFileSync(path.join(FROZEN, sheet), 'utf8'));
      out[id][sheet] = crypto.createHash('sha256').update(text).digest('hex');
    }
  }
  return out;
}

if (process.env.RECOLOR_GOLDEN_UPDATE) {
  test('write the recolour golden', () => {
    const painted = current();
    fs.writeFileSync(GOLDEN, JSON.stringify(painted, null, 1) + '\n');
    assert.deepEqual(JSON.parse(fs.readFileSync(GOLDEN, 'utf8')), painted, 'the golden reads back as what was painted');
  });
} else {
  test('every theme paints the 14 frozen sheets as the golden says', () => {
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    const now = current();
    assert.deepEqual(Object.keys(now), Object.keys(golden), 'the themes');
    assert.equal(Object.keys(golden[AppThemes.DEFAULT_THEME_ID]).length, 14, 'the sheets');
    for (const id of Object.keys(golden)) assert.deepEqual(now[id], golden[id], id);
  });
}

// The engine's parts, which CSS custom properties will stand on: every use
// scanColors finds is its slot's text, and putting slotColor in each use is
// what text() paints, for every theme.
const sheets = () =>
  fs
    .readdirSync(FROZEN)
    .filter((f) => f.endsWith('.css'))
    .sort()
    .map((name) => [name, fs.readFileSync(path.join(FROZEN, name), 'utf8')]);
const themes = () => [null, ...AppThemes.listAppThemes().map((t) => AppThemes.getAppTheme(t.id))];

test('scanColors gives each colour of a sheet once, in order, as written', () => {
  for (const [name, css] of sheets()) {
    const uses = AppThemes.scanColors(css);
    assert.ok(uses.length > 0, name);
    let last = 0;
    for (const { start, end, slot } of uses) {
      assert.ok(start >= last && end >= start, `${name} ${start}`);
      assert.equal(css.slice(start, end), slot.text, `${name} ${start}`);
      assert.ok(['plain', 'border', 'onFill', 'accentDecl', 'scheme'].includes(slot.kind), slot.kind);
      last = end;
    }
  }
});

test('slotColor in every use of a sheet is what text() paints, for every theme', () => {
  const scanned = sheets().map(([name, css]) => [name, css, AppThemes.scanColors(css)]);
  for (const theme of themes()) {
    const recolor = AppThemes.createRecolor(theme);
    for (const [name, css, uses] of scanned) {
      let out = '';
      let done = 0;
      for (const { start, end, slot } of uses) {
        out += css.slice(done, start) + AppThemes.slotColor(theme, slot);
        done = end;
      }
      out += css.slice(done);
      assert.equal(out, recolor.text(css), `${theme ? theme.id : 'default'} ${name}`);
    }
  }
});

test('the default theme puts back what is written; paper fills and fonts have no use', () => {
  const slot = { kind: 'plain', text: '#333' };
  assert.equal(AppThemes.slotColor(null, slot), '#333');
  assert.deepEqual(AppThemes.scanColors('.a { background: #fff; color: #333 } .b { font-family: black }'), []);
  assert.deepEqual(
    AppThemes.scanColors('.a { border: 1px solid #333 }').map((u) => u.slot.kind),
    ['border'],
  );
  assert.deepEqual(
    AppThemes.scanColors('.a { background: #8088ff; color: #fff }').map((u) => u.slot.kind),
    ['plain', 'onFill'],
  );
  assert.deepEqual(
    AppThemes.scanColors(':root { --accent: #8088ff; color-scheme: dark }').map((u) => [u.slot.kind, u.slot.text]),
    [
      ['accentDecl', '#8088ff'],
      ['scheme', 'dark'],
    ],
  );
});

test("themeVariables declares each variable of the manifest with its slot's colour", () => {
  const manifest = { '--axc-a': { kind: 'plain', text: '#333' }, '--axc-b': { kind: 'scheme', text: 'dark' } };
  assert.equal(AppThemes.themeVariables(null, manifest), '--axc-a: #333;\n--axc-b: dark;');
  const light = AppThemes.getAppTheme('light-modern');
  assert.equal(AppThemes.themeVariables(light, manifest), `--axc-a: ${AppThemes.createRecolor(light).color('#333')};\n--axc-b: light;`);
});
