// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NO_MARKS, marked } from '../../../src/views/processes/marks';
import { taskLines, type ListState, type OwnerLine, type ProcessLine } from '../../../src/views/processes/owner-lines';
import { owner, proc, usage } from './fakes';

const state = (patch: Partial<ListState> = {}): ListState => ({ sessions: new Map(), marks: NO_MARKS, open: new Set(), ...patch });
const owners = (lines: ReturnType<typeof taskLines>) => lines.filter((line): line is OwnerLine => line.kind === 'owner');

test('says that nothing runs', () => {
  assert.deepEqual(taskLines(usage(), state()), [{ kind: 'note', key: 'none', text: 'No session or task is running.' }]);
});

test('a session is a line with its memory against the heaviest', () => {
  const data = usage({ owners: [owner({ rssBytes: 2 * 1024 ** 3, startedAt: Date.parse('2026-11-13T11:00:00Z'), busy: true }), owner({ id: 's2' })] });
  const [first, second] = owners(taskLines(data, state()));
  assert.equal(first?.title, 'Claude session');
  assert.equal(first?.memory, '2.00 GB');
  assert.equal(first?.share, '13% of RAM');
  assert.equal(first?.level, 'high');
  assert.equal(first?.meta, '2 processes · CPU 2.0% · up 1h 00m');
  assert.deepEqual([first?.bar, second?.bar], [1, 0.5]);
  assert.deepEqual([first?.badge, first?.step, second?.badge, second?.found], ['working', 'stop', null, true]);
});

test('what was asked to stop says so, and then can be forced', () => {
  const data = usage({ owners: [owner(), owner({ id: 's2' }), owner({ id: 's3', stopRequested: true })] });
  const marks = marked(marked(NO_MARKS, 'stopping', ['session:s1'], true), 'stopAsked', ['session:s2'], true);
  assert.deepEqual(
    owners(taskLines(data, state({ marks }))).map((line) => [line.step, line.badge]),
    [
      ['stopping', 'stopping…'],
      ['force', 'stopping…'],
      ['force', 'stopping…'],
    ],
  );
});

test('an open session is followed by its processes, the first forty', () => {
  const processes = [proc({ pid: 100, depth: 0, command: null }), proc(), proc({ pid: 102, depth: 9, label: '', name: 'sh' }), proc({ pid: 103, label: '', name: '' }), ...Array.from({ length: 37 }, (_, i) => proc({ pid: 200 + i }))];
  const data = usage({ owners: [owner({ processes })] });
  const marks = marked(NO_MARKS, 'killAsked', ['session:s1#101'], true);
  const lines = taskLines(data, state({ marks, open: new Set(['session:s1']) }));
  const shown = lines.filter((line): line is ProcessLine => line.kind === 'process');
  assert.equal(shown.length, 40);
  assert.deepEqual(
    shown.slice(0, 4).map((line) => [line.name, line.depth, line.step, line.command]),
    [
      ['node cli.js', 0, 'root', null],
      ['node cli.js', 1, 'force', 'node cli.js'],
      ['sh', 6, 'kill', 'node cli.js'],
      ['?', 1, 'kill', 'node cli.js'],
    ],
  );
  assert.equal(shown[1]?.meta, 'PID 101 · CPU 1.0% · 1 MB');
  assert.deepEqual(lines.at(-1), { kind: 'note', key: 'session:s1|more', text: '…and 1 more process, 1 MB in all.' });
});

test('an open session with no process says so', () => {
  const lines = taskLines(usage({ owners: [owner()] }), state({ open: new Set(['session:s1']) }));
  assert.deepEqual(lines[1], { kind: 'note', key: 'session:s1|none', text: 'No process found for this PID.' });
});
