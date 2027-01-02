// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const search = require('../shared/src/file-search.ts');

const form = (more) => ({ ...search.EMPTY_SEARCH, query: 'ab', ...more });
const match = (line, column, more) => ({ line, column, length: 2, text: 'ab', before: ' '.repeat(column), after: ' end', ...more });
const files = [
  { path: 'src/a.ts', matches: [match(1, 0), match(2, 4)] },
  { path: 'b.md', matches: [match(3, 1)] },
];

test('the options of a search, or none while there is nothing to search for', () => {
  assert.deepEqual(search.queryOptions(form({ include: '*.ts', matchCase: true })), { query: 'ab', isRegex: false, matchCase: true, wholeWord: false, preserveCase: false });
  assert.equal(search.searchOpts(form({ query: '' })), null);
  assert.deepEqual(search.searchOpts(form()), { query: 'ab', isRegex: false, matchCase: false, wholeWord: false, preserveCase: false, maxResults: search.MAX_RESULTS });
  const narrowed = search.searchOpts(form({ include: ' *.ts ', exclude: ' dist ' }));
  assert.equal(narrowed.include, '*.ts');
  assert.equal(narrowed.exclude, 'dist');
  // Asked for only when it is on: an older computer refuses what it does not know.
  assert.equal('includeIgnored' in search.searchOpts(form({ includeIgnored: false })), false);
  assert.equal(search.searchOpts(form({ includeIgnored: true })).includeIgnored, true);
});

test('what is dismissed leaves the results', () => {
  const noFile = search.dismissFile(search.NO_DISMISSED, 'b.md');
  assert.deepEqual(search.visibleFiles(files, noFile), [files[0]]);
  const noMatch = search.dismissMatch(search.NO_DISMISSED, 'src/a.ts', files[0].matches[0]);
  assert.deepEqual(search.visibleFiles(files, noMatch)[0].matches, [files[0].matches[1]]);
  const noOnly = search.dismissMatch(search.NO_DISMISSED, 'b.md', files[1].matches[0]);
  assert.equal(search.visibleFiles(files, noOnly).length, 1);
});

test('the summary counts matches and files', () => {
  assert.equal(search.summaryText([], false), 'No results');
  assert.equal(search.summaryText([files[1]], false), '1 result in 1 file');
  assert.equal(search.summaryText(files, true), '3 results in 2 files (there are more results than shown)');
  assert.deepEqual(search.countMatches(files), { matches: 3, files: 2 });
});

test('rows: each file, then its matches unless it is collapsed', () => {
  const rows = search.resultRows(files, new Set(['src/a.ts']));
  assert.deepEqual(
    rows.map((row) => row.kind),
    ['file', 'file', 'match'],
  );
  assert.equal(search.matchKey(match(3, 1)), '3:1');
  assert.deepEqual(search.splitPath('src/a.ts'), { name: 'a.ts', folder: 'src' });
  assert.deepEqual(search.splitPath('a.ts'), { name: 'a.ts', folder: '' });
});

test('a match row drops the indentation and cuts a long start', () => {
  assert.deepEqual(search.matchParts(match(1, 2)), { before: '', text: 'ab', after: ' end' });
  assert.equal(search.matchParts(match(1, 0, { before: 'x'.repeat(30) })).before, `…${'x'.repeat(24)}`);
});

test('the replacement of a match, with the groups of a regular expression', () => {
  assert.equal(search.replacementText(form({ replace: 'z' }), match(1, 0)), 'z');
  assert.equal(search.replacementText(form({ query: '(a)b', isRegex: true, replace: '$1$1' }), match(1, 0)), 'aa');
  assert.equal(search.replacementText(form({ query: '(a)b', isRegex: true, replace: '$1' }), match(1, 9, { before: 'cut' })), 'a');
  assert.equal(search.replacementText(form({ query: '(', isRegex: true, replace: 'z' }), match(1, 0)), 'z');
});

test('the targets of a replace: every match shown, one file or one match', () => {
  const at = { line: 2, column: 4, length: 2, text: 'ab' };
  assert.equal(search.replaceTargets(files).length, 2);
  assert.deepEqual(search.replaceTargets(files, { path: 'src/a.ts', match: at }), [{ path: 'src/a.ts', matches: [at] }]);
  assert.deepEqual(search.replaceTargets(files, { match: { line: 9, column: 9 } }), []);
  const sent = search.replaceOpts(form({ replace: 'z' }), []);
  assert.equal(sent.replace, 'z');
  assert.deepEqual(sent.files, []);
});

test('what a finished replace tells', () => {
  assert.deepEqual(search.replaceReport({ ok: true }), { title: 'Nothing was replaced', message: '' });
  assert.equal(search.replaceReport({ ok: true, replaced: 1, files: 1 }).title, 'Replaced 1 match in 1 file');
  const skipped = Array.from({ length: 7 }, (_, n) => ({ path: `f${n}`, reason: 'changed' }));
  const report = search.replaceReport({ ok: true, replaced: 3, files: 2, skipped });
  assert.equal(report.title, 'Replaced 3 matches in 2 files');
  assert.match(report.message, /^Left alone:\nf0: changed\n[\s\S]*and 2 more$/);
  assert.equal(search.replaceReport({ ok: true, replaced: 2, skipped: skipped.slice(0, 1) }).message, 'Left alone:\nf0: changed');
});
