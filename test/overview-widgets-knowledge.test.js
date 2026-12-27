// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the code graphs (shared/src/overview/widgets/knowledge.ts): the graph of each folder, what is not in it,
// the functions called most and the languages.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { ago, MINUTE, rowsOf, SHOP, viewIn, wrongStates } = require('../testing/overview-rig');

const API = '/work/api';
const knowledge = (view, repoPath) => ({ op: 'open-tab', tab: 'knowledge', view, ...(repoPath && { repoPath }) });
const graph = (rest = {}) => ({ nodes: 8214, links: 17_930, indexedAt: ago(5 * MINUTE), leftOut: 0, inPart: 0, unreadable: 0, ...rest });
const folder = (rest = {}) => ({ path: SHOP, name: 'shop', graph: graph(), job: null, ...rest });
const code = (rest = {}) => ({ path: SHOP, name: 'shop', of: '1', languages: [], called: [], ...rest });
const graphsIn = (id, ...folders) => viewIn(id, { graphs: { folders } });
const codeIn = (id, folders, unread = []) => viewIn(id, { architecture: { folders, unread } });
const retry = (source) => ({ label: 'Retry', action: { op: 'read-again', sources: [source] } });

test('all of them say when they are being read, off or failed', () => {
  assert.deepEqual(wrongStates('kgraph', { graphs: { folders: [folder()] } }), []);
  assert.deepEqual(wrongStates('coverage', { graphs: { folders: [folder({ graph: graph({ leftOut: 1 }) })] } }), []);
  const architecture = { folders: [code({ called: [{ name: 'a.b', callers: 2 }], languages: [{ language: 'Go', files: 1 }] })], unread: [] };
  assert.deepEqual(wrongStates('hotspots', { architecture }), []);
  assert.deepEqual(wrongStates('langs', { architecture }), []);
});

test('with nothing to show each says why; a graph that could not be read is never told as none', () => {
  const trouble = (source, name = 'shop') => ({ text: 'A code graph could not be read', why: `${name}: Locked.`, act: retry(source) });
  const unread = [{ path: SHOP, name: 'shop', message: 'Locked.' }];
  assert.deepEqual(graphsIn('kgraph'), { state: 'empty', text: 'No folders' });
  assert.deepEqual(graphsIn('coverage'), { state: 'empty', text: 'No code graph yet' });
  assert.deepEqual(graphsIn('coverage', folder({ graph: null })), { state: 'empty', text: 'No code graph yet' });
  assert.deepEqual(graphsIn('coverage', folder()), { state: 'empty', text: 'Everything was read' });
  assert.deepEqual(graphsIn('coverage', folder({ graph: null, unread: 'Locked.' })), { state: 'error', ...trouble('graphs') });
  assert.deepEqual(graphsIn('coverage', folder(), folder({ path: API, name: 'api', graph: null, unread: 'Locked.' })), { state: 'error', ...trouble('graphs', 'api') });
  for (const [id, folders, text] of [
    ['hotspots', [], 'No code graph yet'],
    ['langs', [], 'No code graph yet'],
    ['hotspots', [code()], 'No function is called by another'],
    ['langs', [code({ languages: [{ language: 'Go', files: 0 }] })], 'No files in the code graph'],
  ]) {
    assert.deepEqual(codeIn(id, folders), { state: 'empty', text });
    assert.deepEqual(codeIn(id, folders, unread), { state: 'error', ...trouble('architecture') });
  }
});

test('a folder says how large its graph is and has the button for it, but while it is being indexed', () => {
  const button = (label) => [{ label, action: { op: 'index-folder', folder: SHOP } }];
  const row = { key: SHOP, icon: 'graph', text: 'shop', open: knowledge('overview', SHOP) };
  const size = '8,214 nodes · 17,930 links · 5m ago';
  for (const [rest, says] of [
    [{}, { detail: size, lines: 1, buttons: button('Refresh') }],
    [{ graph: graph({ nodes: 1, links: 1, indexedAt: null }) }, { detail: '1 node · 1 link', lines: 1, buttons: button('Refresh') }],
    [{ graph: null }, { state: 'Not indexed', buttons: button('Index') }],
    [{ job: { state: 'running', kind: 'refresh', error: null } }, { state: 'Refreshing…', tone: 'busy', detail: size, lines: 1, buttons: [] }],
    [{ job: { state: 'failed', kind: 'index', error: 'No space.' } }, { state: 'Indexing failed', tone: 'bad', detail: 'No space.', lines: 1, buttons: button('Refresh') }],
    [
      { graph: null, unread: 'Locked.' },
      { state: 'Not read', tone: 'bad', detail: 'Locked.', lines: 1, buttons: button('Refresh') },
    ],
    [
      { graph: null, unread: 'Locked.', job: { state: 'failed', error: 'No space.' } },
      { state: 'Indexing failed', tone: 'bad', detail: 'No space. · Locked.', lines: 1, buttons: button('Refresh') },
    ],
  ])
    assert.deepEqual(rowsOf(graphsIn('kgraph', folder(rest))), [{ ...row, ...says }]);
  const queued = rowsOf(graphsIn('kgraph', folder({ graph: null, job: { state: 'queued' } })))[0];
  assert.deepEqual([queued.tone, queued.buttons, queued.state.length > 0], ['busy', [], true]);
  const view = graphsIn('kgraph', folder({ graph: null, unread: 'Locked.' }), folder({ path: API, name: 'api', graph: null, unread: 'Gone.' }));
  assert.deepEqual([view.total, view.trouble], [2, { text: '2 code graphs could not be read', why: 'shop: Locked.\napi: Gone.', act: retry('graphs') }]);
});

test('what is not in a graph is told in the words of its tab, for the folders that miss something', () => {
  const view = graphsIn('coverage', folder({ graph: graph({ leftOut: 1200, inPart: 3, unreadable: 2 }) }), folder({ path: API, name: 'api', graph: graph({ inPart: 1 }) }), folder({ path: '/work/web', name: 'web' }));
  assert.deepEqual(rowsOf(view), [
    { key: SHOP, icon: 'folder', tone: 'warn', text: 'shop', detail: '1,200 left out · 3 read in part · 2 could not be read', lines: 1, meta: '1,205 files', open: knowledge('coverage', SHOP) },
    { key: API, icon: 'folder', text: 'api', detail: '1 read in part', lines: 1, meta: '1 file', open: knowledge('coverage', API) },
  ]);
  assert.deepEqual([view.count, view.total, view.trouble], ['1,206 files', 2, undefined]);
  assert.equal(graphsIn('coverage', folder({ graph: graph({ leftOut: 1 }) }), folder({ path: API, graph: null, unread: 'Locked.' })).trouble.text, 'A code graph could not be read');
});

test('the functions called most are ten at most, of all the folders together', () => {
  const called = (count, prefix) => Array.from({ length: count }, (_, index) => ({ name: `${prefix}.fn${index}`, callers: 100 - index * 2 }));
  const one = codeIn('hotspots', [code({ called: called(12, 'shop.cart') })]);
  assert.deepEqual([rowsOf(one).length, one.total], [10, 10]);
  assert.deepEqual(rowsOf(one)[0], { key: `${SHOP}:shop.cart.fn0`, icon: 'graph', text: 'fn0', meta: '100 callers', open: { op: 'open-symbol', folder: SHOP, name: 'shop.cart.fn0' } });
  const two = codeIn('hotspots', [code({ called: [{ name: 'a', callers: 1 }] }), code({ path: API, name: 'api', called: [{ name: 'b', callers: 7 }] })], [{ path: API, name: 'api', message: 'Locked.' }]);
  assert.deepEqual(
    rowsOf(two).map(({ text, detail, lines, meta }) => [text, detail, lines, meta]),
    [
      ['b', 'api', 1, '7 callers'],
      ['a', 'shop', 1, '1 caller'],
    ],
  );
  assert.equal(two.trouble.why, 'api: Locked.');
});

test('the languages of all the folders are added up, those with the most files first', () => {
  const files = (language, count) => ({ language, files: count });
  const view = codeIn('langs', [code({ languages: [files('TypeScript', 1500), files('CSS', 5), files('Bash', 5), files('Empty', 0)] }), code({ path: API, languages: [files('TypeScript', 500), files('Go', 1)] })], [{ path: API, name: 'api', message: 'Locked.' }]);
  assert.deepEqual(
    view.body.bars.map(({ label, share, text }) => [label, share, text]),
    [
      ['TypeScript', 1, '2,000'],
      ['Bash', 0.0025, '5'],
      ['CSS', 0.0025, '5'],
      ['Go', 0.0005, '1'],
    ],
  );
  assert.deepEqual([view.body.bars[3].title, view.body.bars[3].open, view.count, view.trouble.text], ['Go: 1 file', knowledge('overview'), '2,011 files', 'A code graph could not be read']);
});
