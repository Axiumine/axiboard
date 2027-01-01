// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A job's log as rows: what folds, what a search finds and what shows of a line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { actionsRows, gitlabRows, isOpen, OWN_FOLDS, piecesOf, searchRows, turn, visibleRows, type Folds, type LogRow } from '../../../src/views/forges/log-model';

const ESC = '\u001b';
const LOG = '2026-01-02T10:00:00Z ##[group]Install\nnpm ci\n##[endgroup]\n##[error]It broke\n##[warning]Careful\n##[debug]why\nplain';

const ids = (rows: readonly LogRow[]) => rows.map((row) => row.id);

test('a log of Actions: its groups folded, its marks read, each line numbered and timed', () => {
  const rows = actionsRows(LOG, { prefix: 'w', under: [] });
  assert.deepEqual(
    rows.map((row) => [row.number, row.text, row.mark ?? '', row.tone ?? '', row.under]),
    [
      [1, 'Install', '', '', []],
      [2, 'npm ci', '', '', ['w:0']],
      [3, 'It broke', '✕ ', 'danger', []],
      [4, 'Careful', '! ', 'warning', []],
      [5, 'why', '', 'muted', []],
      [6, 'plain', '', '', []],
    ],
  );
  assert.deepEqual(rows[0]?.fold, { folded: true });
  assert.equal(rows[0].time, '2026-01-02T10:00:00Z');
  assert.deepEqual(actionsRows('', { prefix: 'w', under: [] }), []);
  assert.deepEqual(actionsRows('x', { prefix: 's1', under: ['s1'] })[0]?.under, ['s1']);
});

test('the codes of a log of Actions are its colours, and no search reads them', () => {
  const [red, cut] = actionsRows(`2026-01-02T10:00:00Z ${ESC}[31mnpm${ESC}[0m test\n${ESC}]0;title\u0007end`, { prefix: 'w', under: [] });
  assert.equal(red?.text, 'npm test');
  assert.equal(red.spans?.[0]?.style.color, '#e0617a');
  assert.equal(cut?.text, 'end');
  assert.equal(searchRows([red], OWN_FOLDS, '31m').hits.length, 0);
  assert.equal(searchRows([red], OWN_FOLDS, 'npm test').hits.length, 1);
});

test('a log of GitLab keeps its colours and sections, and drops the other escape sequences', () => {
  const raw = `section_start:1:setup[collapsed=true]\r${ESC}[31mred${ESC}[0m\n${ESC}(Bin\nsection_end:2:setup\r${ESC}]8;;http://x\u0007one${ESC}]8;;\u0007 ${ESC}]8;;http://y${ESC}\\two${ESC}]8;;${ESC}\\ ${ESC})0end\n${ESC}]0;title\nnext\n${ESC}]0;t\nlast\u0007\n`;
  const rows = gitlabRows(raw);
  assert.deepEqual(
    rows.map((row) => row.text),
    ['red', 'in', 'one two end', '', 'next', '', 'last\u0007'],
  );
  assert.deepEqual(rows[0]?.fold, { folded: true });
  assert.deepEqual(rows[1]?.under, ['1']);
  assert.equal(rows[0].spans?.[0]?.style.color, '#e0617a');
  assert.deepEqual(gitlabRows(''), []);
});

const step: LogRow = { id: 's1', text: 'Build', under: [], fold: { folded: true, sealed: true } };
const group: LogRow = { id: 'g', text: 'Install', under: ['s1'], fold: { folded: true } };
const line: LogRow = { id: 'l', text: 'npm ci', under: ['s1', 'g'] };
const after: LogRow = { id: 'a', text: 'Done with npm', under: [] };
const ROWS = [step, group, line, after];
const OPEN: Folds = { base: 'open', turned: new Map() };
const SHUT: Folds = { base: 'folded', turned: new Map() };

test('a fold starts as its row says, and is turned, unfolded or folded with the others', () => {
  const fold = { folded: true };
  assert.equal(isOpen(OWN_FOLDS, 'g', fold), false);
  assert.equal(isOpen(turn(OWN_FOLDS, 'g', fold), 'g', fold), true);
  assert.equal(isOpen(turn(turn(OWN_FOLDS, 'g', fold), 'g', fold), 'g', fold), false);
  // A row unfolded by hand stays open when it comes to start open by itself.
  assert.equal(isOpen(turn(OWN_FOLDS, 'g', fold), 'g', { folded: false }), true);
  assert.equal(isOpen(OPEN, 'g', fold), true);
  assert.equal(isOpen(SHUT, 'g', { folded: false }), false);
});

test('a folded row hides what is under it, unless a search holds it open', () => {
  assert.deepEqual(ids(visibleRows(ROWS, OWN_FOLDS, new Set())), ['s1', 'a']);
  assert.deepEqual(ids(visibleRows(ROWS, turn(OWN_FOLDS, 's1', { folded: true }), new Set())), ['s1', 'g', 'a']);
  assert.deepEqual(ids(visibleRows(ROWS, turn(OWN_FOLDS, 's1', { folded: true }), new Set(['g']))), ['s1', 'g', 'l', 'a']);
  assert.deepEqual(ids(visibleRows(ROWS, OPEN, new Set())), ['s1', 'g', 'l', 'a']);
});

test('a search reads the folded groups, but not a folded step', () => {
  assert.deepEqual(searchRows(ROWS, OWN_FOLDS, 'NPM'), { hits: [{ id: 'a', at: 3 }], holding: new Set() });
  const open = searchRows(ROWS, turn(OWN_FOLDS, 's1', { folded: true }), 'npm');
  assert.deepEqual(
    open.hits.map((hit) => hit.id),
    ['l', 'a'],
  );
  assert.deepEqual([...open.holding], ['s1', 'g']);
  assert.deepEqual(searchRows(ROWS, OPEN, '').hits, []);
});

test('what shows of a line: its columns from the left one, with what is searched apart', () => {
  const row: LogRow = { id: '1', text: 'a\tfind me, Find\nme', under: [] };
  assert.deepEqual(
    piecesOf(row, { needle: 'find', left: 0, width: 100 }).map((piece) => [piece.text, piece.hit]),
    [
      ['a    ', false],
      ['find', true],
      [' me, ', false],
      ['Find', true],
      [' me', false],
    ],
  );
  assert.deepEqual(
    piecesOf(row, { needle: '', left: 5, width: 4 }).map((piece) => piece.text),
    ['find'],
  );
  const coloured: LogRow = {
    id: '2',
    text: 'redblue',
    under: [],
    spans: [
      { text: 'red', style: { color: 'r' } },
      { text: 'blue', style: {} },
    ],
  };
  assert.deepEqual(
    piecesOf(coloured, { needle: '', left: 2, width: 3 }).map((piece) => piece.text),
    ['d', 'bl'],
  );
});
