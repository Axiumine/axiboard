// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's index gaps, modules, coverage, queries, ADR outline, graph comparison and
// index jobs, from the TypeScript source loaded as it is (the other tests run its classic copy).
const test = require('node:test');
const assert = require('node:assert/strict');

const KM = require('../shared/src/knowledge-model.ts');

test('indexGaps reads the files read in part, unusable, skipped and left out, with why', () => {
  const g = KM.indexGaps({
    parse_partial: { files: [{ path: 'web/style.css', error_ranges: '40-40' }, 'plain.css', { path: 'top.sql' }], count: 3 },
    parse_unusable: { files: [{ path: 'a.bin', reason: 'binary' }, { path: 'b.bin', error: 'bad utf-8' }, { path: 'c.bin' }, null], count: 4 },
    skipped: { files: [{ path: 's.js', reason: 'too big' }, 's2.js'], count: 2 },
    not_indexed: {
      files: [{ path: 'logo.png', reason: 'ignored-suffix' }, { path: 'gen.js' }, { path: 'a.png', reason: 'ignored-suffix' }, 'raw.js', { path: 'x.o', reason: 'binary' }],
      files_count: 5,
      dirs: ['.cache', { path: 'tmp/out' }, { path: '' }, {}, null, ''],
      dirs_count: 2,
    },
    coverage_note: 'Best-effort signal',
  });
  assert.deepEqual(g.partial, [
    { path: 'web/style.css', ranges: '40-40' },
    { path: 'plain.css', ranges: null },
    { path: 'top.sql', ranges: null },
  ]);
  assert.deepEqual(g.unusable, [
    { path: 'a.bin', reason: 'binary' },
    { path: 'b.bin', reason: 'bad utf-8' },
    { path: 'c.bin', reason: null },
    { path: '', reason: null },
  ]);
  assert.deepEqual(g.skipped, [
    { path: 's.js', reason: 'too big' },
    { path: 's2.js', reason: null },
  ]);
  assert.deepEqual(
    g.notIndexed.map((f) => [f.path, f.reason]),
    [
      ['logo.png', 'ignored-suffix'],
      ['gen.js', null],
      ['a.png', 'ignored-suffix'],
      ['raw.js', null],
      ['x.o', 'binary'],
    ],
  );
  assert.deepEqual(g.notIndexedDirs, ['.cache', 'tmp/out']);
  assert.deepEqual(g.reasons, [
    { reason: 'ignored-suffix', count: 2 },
    { reason: 'other', count: 2 },
    { reason: 'binary', count: 1 },
  ]);
  assert.deepEqual(g.partialByFolder, [
    { folder: '.', count: 2 },
    { folder: 'web', count: 1 },
  ]);
  assert.equal(g.note, 'Best-effort signal');
});

test('indexGaps gives a row with no path an empty one', () => {
  const g = KM.indexGaps({ parse_partial: { files: [{ error_ranges: '1-2' }] }, skipped: { files: [{ reason: 'big' }] }, not_indexed: { files: [{ reason: 'ignored' }] } });
  assert.deepEqual(g.partial, [{ path: '', ranges: '1-2' }]);
  assert.deepEqual(g.skipped, [{ path: '', reason: 'big' }]);
  assert.deepEqual(g.notIndexed, [{ path: '', reason: 'ignored' }]);
});

test('indexGaps counts are whole, never below the rows listed, and say which lists are complete', () => {
  const g = KM.indexGaps({
    parse_partial: { files: ['a', 'b'], count: 1 },
    parse_unusable: { files: ['c'], count: 9 },
    skipped: { count: 0 },
    not_indexed: { files: ['d'], files_count: 1, dirs: ['e'], dirs_count: 4 },
  });
  assert.deepEqual(g.counts, { partial: 2, unusable: 9, skipped: 0, notIndexed: 1, notIndexedDirs: 4 });
  assert.deepEqual(g.listed, { partial: 2, unusable: 1, skipped: 0, notIndexed: 1, notIndexedDirs: 1 });
  assert.deepEqual(g.complete, { partial: true, unusable: false, skipped: true, notIndexed: true, notIndexedDirs: false });
  assert.equal(g.truncated, true, 'a list is short of its count');
});

test('indexGaps is truncated when CBM says so, even if every list is whole', () => {
  assert.equal(KM.indexGaps({ skipped: { files: ['a'], count: 1, truncated: true } }).truncated, true);
  assert.equal(KM.indexGaps({ skipped: { files: ['a'], count: 1, truncated: false } }).truncated, false);
  assert.equal(KM.indexGaps({ parse_partial: null, skipped: 0 }).truncated, false);
});

test('indexGaps has nothing for a status that has no gaps, or no status', () => {
  for (const none of [null, undefined, {}]) {
    const g = KM.indexGaps(none);
    assert.deepEqual([g.partial, g.unusable, g.skipped, g.notIndexed, g.notIndexedDirs, g.reasons, g.dirsByName, g.partialByFolder, g.note], [[], [], [], [], [], [], [], [], null]);
    assert.deepEqual(g.counts, { partial: 0, unusable: 0, skipped: 0, notIndexed: 0, notIndexedDirs: 0 });
    assert.equal(g.truncated, false);
  }
  assert.deepEqual(KM.indexGaps({ parse_partial: { files: 'no' } }).partial, []);
  assert.deepEqual(KM.indexGaps({ not_indexed: { dirs: 'no' } }).notIndexedDirs, []);
});

test('dirsByName groups left-out folders by name, most places first, ties by name', () => {
  assert.deepEqual(KM.dirsByName(['.claude', 'a/.claude', 'a/b/.claude/', 'node_modules', '.git', 'x/.git']), [
    { name: '.claude', count: 3, where: ['.', 'a', 'a/b'] },
    { name: '.git', count: 2, where: ['.', 'x'] },
    { name: 'node_modules', count: 1, where: ['.'] },
  ]);
  assert.deepEqual(KM.dirsByName(['', '/', '//']), []);
  assert.deepEqual(KM.dirsByName([]), []);
});

test('byTopFolder counts paths by their first folder, most first, ties by name, a top file as "."', () => {
  assert.deepEqual(
    KM.byTopFolder(['b/x.js', 'a/y.js', 'a/z.js', 'top.js', 'b/w/v.js', 'c/q.js', '', '/lead/x.js']),
    [
      { folder: 'a', count: 2 },
      { folder: 'b', count: 2 },
      { folder: '.', count: 2 },
      { folder: 'c', count: 1 },
      { folder: 'lead', count: 1 },
    ].sort((x, y) => y.count - x.count || x.folder.localeCompare(y.folder)),
  );
  assert.deepEqual(KM.byTopFolder([]), []);
});

test('modulesModel reads each repository inside a folder, with a safe kind and state', () => {
  const m = KM.modulesModel({
    modules: [{ path: '/w/p/libs/a', rel: 'libs/a', kind: 'submodule', state: 'in', gaps: 2, graph: 'p', attached: 1 }, { path: '/w/p/tools/x', rel: 'tools/x', kind: 'checkout', state: 'own', gaps: 'x', graph: '' }, { path: '/w/p/odd', rel: 'odd', kind: 'weird', state: 'nope' }, { state: 'out' }],
    limited: 1,
  });
  assert.deepEqual(m.modules, [
    { path: '/w/p/libs/a', rel: 'libs/a', kind: 'submodule', state: 'in', gaps: 2, graph: 'p', attached: true },
    { path: '/w/p/tools/x', rel: 'tools/x', kind: 'checkout', state: 'own', gaps: 0, graph: null, attached: false },
    { path: '/w/p/odd', rel: 'odd', kind: 'clone', state: 'unknown', gaps: 0, graph: null, attached: false },
    { path: '', rel: '', kind: 'clone', state: 'out', gaps: 0, graph: null, attached: false },
  ]);
  assert.equal(m.limited, true);
  assert.deepEqual(KM.modulesModel(null), { modules: [], limited: false });
  assert.deepEqual(KM.modulesModel({ modules: 'no' }), { modules: [], limited: false });
});

test("the texts that say where a module's code is and what it is", () => {
  assert.deepEqual(Object.keys(KM.MODULE_STATE_TEXT), ['own', 'in', 'out', 'unknown']);
  assert.match(KM.MODULE_STATE_TEXT.out, /in no graph/);
  assert.deepEqual({ ...KM.MODULE_KIND_TEXT }, { submodule: 'submodule', clone: 'repository', checkout: 'checkout of another repository' });
});

test('coverageModel reads each path asked about, what to do with it and where it stands', () => {
  const c = KM.coverageModel({
    signal: 'best_effort',
    indexed_at: '2026-01-02T03:04:05Z',
    caveat: 'maybe',
    has_more: 1,
    scopes: [{ id: 's' }],
    paths: [{ path: 'gen/out.ts', status: 'excluded', freshness: 'not_tracked', recommended_action: 'reindex', coverage: [{ path: 'gen/out.ts', kind: 'not_indexed_file', detail: 'gitignore' }, {}] }, { requested_path: 'asked.ts' }, {}],
  });
  assert.deepEqual(c.paths, [
    {
      path: 'gen/out.ts',
      status: 'excluded',
      freshness: 'not_tracked',
      action: 'reindex',
      details: [
        { path: 'gen/out.ts', kind: 'not_indexed_file', detail: 'gitignore' },
        { path: null, kind: null, detail: null },
      ],
    },
    { path: 'asked.ts', status: null, freshness: null, action: null, details: [] },
    { path: '', status: null, freshness: null, action: null, details: [] },
  ]);
  assert.deepEqual([c.signal, c.indexedAt, c.caveat, c.scopes, c.hasMore], ['best_effort', '2026-01-02T03:04:05Z', 'maybe', [{ id: 's' }], true]);
  assert.deepEqual(KM.coverageModel({ paths: [{ path: 'a', coverage: 'no' }], scopes: 'no' }).paths[0].details, []);
  assert.deepEqual(KM.coverageModel(null), { signal: null, indexedAt: null, caveat: null, paths: [], scopes: [], hasMore: false });
});

test('queryTable reads the columns of either spelling and the rows as lists or as objects', () => {
  const q = KM.queryTable({ columns: ['f.name', 'n'], rows: [['main', 3], { 'f.name': 'x', n: 4 }, null], total: 3, has_more: true, truncated: true, next_cursor: 'k' });
  assert.deepEqual(q, {
    columns: ['f.name', 'n'],
    rows: [
      ['main', 3],
      ['x', 4],
      [undefined, undefined],
    ],
    total: 3,
    hasMore: true,
    truncated: true,
    cursor: 'k',
  });
  assert.deepEqual(KM.queryTable({ cols: ['a', 7], rows: [[1, 2]] }).columns, ['a', '7']);
  assert.deepEqual(KM.queryTable({ rows: [{ a: 1 }] }), { columns: [], rows: [[]], total: 0, hasMore: false, truncated: false, cursor: null });
  assert.deepEqual(KM.queryTable(null), { columns: [], rows: [], total: 0, hasMore: false, truncated: false, cursor: null });
  assert.deepEqual(KM.queryTable({ rows: 'no' }).rows, []);
});

test('cellText shows a cell as text: strings as they are, other values as JSON', () => {
  assert.equal(KM.cellText('plain'), 'plain');
  assert.equal(KM.cellText(5), '5');
  assert.equal(KM.cellText(false), 'false');
  assert.equal(KM.cellText({ a: [1] }), '{"a":[1]}');
  assert.equal(KM.cellText(null), '');
  assert.equal(KM.cellText(undefined), '');
  const circle = {};
  circle.self = circle;
  assert.equal(KM.cellText(circle), '[object Object]', 'a value JSON cannot write falls back to String()');
  assert.equal(KM.cellText(10n), '10');
});

test('adrOutline reads the headings of the decisions file without their #', () => {
  const o = KM.adrOutline({
    headings: [{ heading: '# Decisions', level: 1, start_line: 1, end_line: 2 }, { heading: '### Context', level: 3, start_line: 3, end_line: 0 }, { level: 0 }, {}],
    total_lines: 5,
    full_content_available: true,
    sections_has_more: true,
  });
  assert.deepEqual(o.headings, [
    { level: 1, title: 'Decisions', start: 1, end: 2 },
    { level: 3, title: 'Context', start: 3, end: null },
    { level: 1, title: '', start: null, end: null },
    { level: 1, title: '', start: null, end: null },
  ]);
  assert.deepEqual([o.lines, o.hasMore, o.empty], [5, true, false]);
});

test('adrOutline is empty only when there is no content and no heading', () => {
  assert.equal(KM.adrOutline({ headings: [], full_content_available: false }).empty, true);
  assert.equal(KM.adrOutline({ headings: [{ heading: 'x' }] }).empty, false);
  assert.equal(KM.adrOutline({ full_content_available: true }).empty, false);
  assert.deepEqual(KM.adrOutline(null), { headings: [], lines: 0, hasMore: false, empty: true });
  assert.equal(KM.adrOutline({ headings: 'no' }).empty, true);
});

test('utf8Bytes counts the bytes of a text as UTF-8, a pair of surrogates as one four-byte character', () => {
  assert.equal(KM.utf8Bytes('aé€😀'), 1 + 2 + 3 + 4);
  assert.equal(KM.utf8Bytes(''), 0);
  assert.equal(KM.utf8Bytes(null), 0);
  assert.equal(KM.utf8Bytes(undefined), 0);
  assert.equal(KM.utf8Bytes('\u007f\u0080߿ࠀ￿'), 1 + 2 + 2 + 3 + 3);
  assert.equal(KM.utf8Bytes('\udc00'), 3, 'a lone low surrogate');
  assert.equal(KM.utf8Bytes('\ud83dx'), 4, 'a high surrogate takes the next unit with it, as the count always did');
  assert.equal(KM.utf8Bytes('x'.repeat(8000)), 8000);
});
