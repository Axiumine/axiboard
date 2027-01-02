// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a drawing and as a list (shared/src/session-map/export-svg.ts, export-markdown.ts).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { API, from, question, session, thing, words } = require('../testing/session-map');

const { mapRoots } = require(srcPaths.file('shared/src/session-map/tree'));
const { NO_FILTERS, seenMap } = require(srcPaths.file('shared/src/session-map/filters'));
const { layoutMap } = require(srcPaths.file('shared/src/session-map/layout'));
const { mapMarkdown } = require(srcPaths.file('shared/src/session-map/export-markdown'));
const { mapSvg } = require(srcPaths.file('shared/src/session-map/export-svg'));
const { originSentence } = require(srcPaths.file('shared/src/session-map/words'));

const palette = { ground: '#111', card: '#222', border: '#333', text: '#eee', dim: '#999', started: '#88f', asked: '#5ac', made: '#777', states: { attention: '#fa0', working: '#08f', ready: '#0cf', idle: '#0c0', stopped: '#888' } };
const LEAD = session('lead', 2, { title: 'Plan *the* work', agent: { id: 'orc', name: 'Orchestrator' }, state: 'working', track: 'Checkout', squad: 'Squad', model: 'Opus', messages: 41, context: 118_400, memory: 24_000_000, pullRequest: 481 });
const CART = session('cart', 34, { ...from('lead'), title: 'Fix <cart> & "totals"', messages: 1, state: 'stopped' });
const FACTS = {
  sessions: [LEAD, CART, session('next', 50, { project: API, ...from('gone') })],
  questions: [question('asks', 'lead')],
  things: [thing('total', 'cart'), thing('page', 'cart', { kind: 'page', name: 'localhost:5173', place: 'http://localhost:5173', note: '' }), thing('odd', 'cart', { place: 'a`b.ts', note: '', at: LEAD.at })],
};
const seen = (over = {}) => seenMap(mapRoots(FACTS), { ...NO_FILTERS, ...over });
const svg = (map, over = {}) => mapSvg(layoutMap(map.roots), { words, palette, ...over });
const texts = (drawing) => [...drawing.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, text]) => text);

describe('the list', () => {
  it('has each card under the one it came from, and nothing in it is read as Markdown', () => {
    assert.equal(
      mapMarkdown(seen(), words),
      `# Session map

## Fernwood Shop

- **Plan \\*the\\* work** (Started by you): Working · Orchestrator · Checkout · Squad · Claude, Opus · 2m ago · 41 msgs · 118k · \\#481 · 24 MB
  - **Fix \\<cart\\> & "totals"**: Closed · No agent · Claude · 34m ago · 1 msg
    - File: \`src/total.ts\` (Edited)
    - Page: \`http://localhost:5173\`
    - File: \`\` a\`b.ts \`\` (2m ago)
  - Asked Database: “Which columns hold money?” (answered · 5m ago · Codex)

## Tidewater API

- **Title of next** (Started by a session that was deleted): Open · No agent · Claude · 50m ago
`,
    );
  });

  it('says where the filters hide a card', () => {
    const map = seen({ chosen: { ...NO_FILTERS.chosen, kind: ['file'] }, hides: ['kind'] });
    assert.match(mapMarkdown(map, words), /- _Hidden by the filters_\n {2}- _Hidden by the filters_\n {4}- File/);
  });

  it('says who started a tree', () => {
    const by = (origin) => originSentence(seenMap(mapRoots({ sessions: [session('a', 1, { origin })], questions: [], things: [] }), { ...NO_FILTERS, showsAlone: true }).roots[0]);
    assert.deepEqual(
      [by({ kind: 'phone', name: '' }), by({ kind: 'voice', name: '' }), by({ kind: 'terminal', name: '' }), by({ kind: 'schedule', name: 'Nightly' }), by({ kind: 'app', name: 'Claude web' })],
      ['Started by you, by phone', 'Started by you, by voice', 'Started by you, in the terminal', 'Started by the schedule Nightly', 'Started by Claude web'],
    );
  });
});

describe('the files left out', () => {
  const MANY = seenMap(mapRoots({ sessions: [session('a', 1)], questions: [], things: [thing('more', 'a', { kind: 'more', name: '4 more files', place: '', note: 'Written by the session' })] }), { ...NO_FILTERS, showsAlone: true, chosen: { ...NO_FILTERS.chosen, kind: ['file'] } });

  it('have a card that is no path, and is of the files for the filters', () => {
    assert.match(mapMarkdown(MANY, words), /\n {2}- 4 more files \(Written by the session\)\n/);
    assert.ok(texts(svg(MANY)).includes('Written by the session'));
  });
});

describe('the drawing', () => {
  it('has every card, with its texts made safe', () => {
    const drawing = svg(seen());
    const said = texts(drawing);
    for (const text of [
      'Working',
      'Plan *the* work',
      'Orchestrator · Checkout · Squad',
      'Claude · 2m ago · 41 msgs · 118k · #481',
      '24 MB',
      'Fix &lt;cart&gt; &amp; &quot;totals&quot;',
      'Database',
      '“Which columns hold money?”',
      'total.ts',
      'You',
      'Deleted session',
      'Fernwood Shop · 2 sessions',
      'Tidewater API · 1 session',
    ])
      assert.ok(said.includes(text), text);
    assert.match(drawing, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+"/);
    assert.ok(!drawing.includes('<style>'));
  });

  it('draws an arrow for each card, dashed for a question', () => {
    const drawing = svg(seen());
    assert.equal((drawing.match(/stroke-width="1\.8"/g) ?? []).length, 7);
    assert.match(drawing, /stroke="#5ac" stroke-width="1\.8" stroke-dasharray/);
  });

  it('fades what is dimmed, and marks what is hidden', () => {
    const dim = svg(seen({ chosen: { ...NO_FILTERS.chosen, project: ['api'] } }));
    assert.ok((dim.match(/<g opacity="0\.34">/g) ?? []).length >= 6);
    const hidden = svg(seen({ chosen: { ...NO_FILTERS.chosen, kind: ['file'] }, hides: ['kind'] }));
    assert.ok(texts(hidden).includes('Hidden by the filters'));
  });

  it('cuts a long title after two lines, and a word that is too long', () => {
    const only = (title) => texts(svg(seenMap(mapRoots({ sessions: [session('a', 1, { title })], questions: [], things: [] }), { ...NO_FILTERS, showsAlone: true })));
    const long = only('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen');
    assert.equal(long.filter((line) => /one|eight|ten/.test(line)).length, 2);
    assert.ok(long.some((line) => line.endsWith('…')));
    assert.ok(only('x'.repeat(90)).some((line) => /^x+…$/.test(line)));
  });

  it('measures with what it is given, and carries its font; control characters are left out', () => {
    const drawing = svg(seen(), { measure: () => 10_000, style: '@font-face{font-family:Inter}' });
    assert.ok(texts(drawing).includes('…'));
    assert.match(drawing, /<style>@font-face\{font-family:Inter\}<\/style>/);
    const odd = mapSvg(layoutMap(seenMap(mapRoots({ sessions: [session('a', 1, { title: 'A\u0007b' })], questions: [], things: [] }), { ...NO_FILTERS, showsAlone: true }).roots), { words, palette });
    assert.ok(texts(odd).includes('Ab'));
  });
});
