// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the keys and the columns of the two tables say for each kind of line.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Graph } from '@axiboard/shared/graph-groups';
import { GRAPH_COLUMNS, graphDetail } from '../../../src/views/processes/graph-columns';
import { graphKeys } from '../../../src/views/processes/graph-keys';
import type { GraphLine, GraphListLine, GroupLine } from '../../../src/views/processes/graph-lines';
import { NO_MARKS, marked } from '../../../src/views/processes/marks';
import { taskLines, type TaskLine } from '../../../src/views/processes/owner-lines';
import { TASK_COLUMNS, detailText } from '../../../src/views/processes/task-columns';
import { taskKeys, type TaskActions } from '../../../src/views/processes/task-keys';
import { GB, owner, proc, usage } from './support';

const cells = <T>(columns: readonly { text: (item: T) => string; tone?: ((item: T) => string | undefined) | undefined }[], line: T) => columns.map((column) => [column.text(line), column.tone?.(line)]);

function linesOf(): TaskLine[] {
  const processes = [proc({ pid: 100, depth: 0, command: null }), proc(), proc({ pid: 102 })];
  const owners = [owner({ processes, busy: true, rssBytes: 4 * GB }), owner({ id: 's2', stopRequested: true, rssBytes: 1024, found: false }), owner({ kind: 'task', id: 't', label: 'dev', found: false, rssBytes: 1.5 * GB, projectPath: null, pid: null }), owner({ id: 's3', rssBytes: 1024 })];
  return taskLines(usage({ owners, totalMemBytes: 0 }), { sessions: new Map(), marks: marked(NO_MARKS, 'killAsked', ['session:s1#102'], true), open: new Set(['session:s1', 'session:s3']) });
}

function nth(lines: readonly TaskLine[], at: number): TaskLine {
  const line = lines[at];
  assert.ok(line);
  return line;
}

function actions(done: string[]): TaskActions {
  return { stop: () => done.push('stop'), force: () => done.push('force'), kill: () => done.push('kill'), openSession: () => done.push('open'), openLog: () => done.push('log'), refresh: () => done.push('refresh') };
}

test('each line of the tasks has its keys', () => {
  const done: string[] = [];
  const lines = linesOf();
  const offered = [undefined, ...lines].map((line) => {
    const keys = taskKeys(line, actions(done));
    for (const key of keys) key.run();
    return keys.map((key) => `${key.key} ${String(key.label)}`).join(', ');
  });
  assert.deepEqual(offered, ['r refresh', 'x stop, o open session, r refresh', 'r refresh', 'x kill, r refresh', 'x force kill, r refresh', 'x force kill, o open session, r refresh', 'x stop, o open log, r refresh', 'x stop, o open session, r refresh', 'r refresh']);
  assert.ok(['stop', 'force', 'kill', 'open', 'log', 'refresh'].every((one) => done.includes(one)));
});

test('the processes of a task lead to its log too', () => {
  const task = owner({ kind: 'task', id: 't', label: 'dev', processes: [proc({ pid: 100, depth: 0 }), proc()] });
  const [, root, child] = taskLines(usage({ owners: [task] }), { sessions: new Map(), marks: NO_MARKS, open: new Set([`task:${String(task.projectPath)}|dev`]) });
  const offered = [root, child].map((line) => taskKeys(line, actions([])).map((key) => key.key));
  assert.deepEqual(offered, [
    ['o', 'r'],
    ['x', 'o', 'r'],
  ]);
});

test('a session being stopped offers no second stop', () => {
  const marks = marked(NO_MARKS, 'stopping', ['session:s1'], true);
  const [line] = taskLines(usage({ owners: [owner()] }), { sessions: new Map(), marks, open: new Set() });
  assert.deepEqual(
    taskKeys(line, actions([])).map((key) => key.key),
    ['o', 'r'],
  );
});

test('the columns of a session, a process, a task and a note', () => {
  const lines = linesOf();
  assert.deepEqual(cells(TASK_COLUMNS, nth(lines, 0)), [
    ['▾ Claude session', undefined],
    ['4.00 GB', 'danger'],
    ['2.0%', undefined],
    ['2', undefined],
    ['—', undefined],
    ['working', 'ok'],
  ]);
  assert.deepEqual(
    lines.map((line) => TASK_COLUMNS.map((column) => column.text(line)).at(-1)),
    ['working', 'root', '', 'kill asked', 'stopping…', 'not measured', '', ''],
  );
  assert.equal(TASK_COLUMNS[5]?.tone?.(nth(lines, 4)), 'warning');
  assert.equal(TASK_COLUMNS[5].tone(nth(lines, 1)), 'muted');
  assert.equal(TASK_COLUMNS[1]?.tone?.(nth(lines, 5)), 'warning');
  assert.equal(TASK_COLUMNS[1].tone(nth(lines, 1)), undefined);
  assert.equal(TASK_COLUMNS[0]?.text(nth(lines, 2)), '    └ node cli.js');
  assert.deepEqual(
    TASK_COLUMNS.map((column) => column.text(nth(lines, 7))),
    ['    No process found for this PID.', '', '', '', '', ''],
  );
});

test('the detail under the table', () => {
  const lines = linesOf();
  assert.equal(detailText(lines[0]), 'Claude · acme/app · PID 100');
  assert.equal(detailText(lines[1]), 'PID 100');
  assert.equal(detailText(lines[2]), 'PID 101 · node cli.js');
  assert.equal(detailText(lines[7]), '');
  assert.equal(detailText(undefined), '');
});

const graph: Graph = { name: 'a', path: '/work/a', bytes: 10, state: 'gone', projectId: null, projectName: null, folder: null };
const group: GroupLine = { kind: 'group', key: 'gone', group: { key: 'gone', title: 'Folder gone', note: 'why', state: 'gone', graphs: [graph], bytes: 10 }, size: '10 B', count: '1 graph', share: null, open: false, busy: false };
const one: GraphLine = { kind: 'graph', key: 'graph:a', graph, title: 'a', size: '10 B', twice: false, indexing: false, deleting: false };

test('the keys of the code graphs', () => {
  const done: string[] = [];
  const graphActions = { remove: (graphs: readonly Graph[], state: string) => done.push(`remove ${String(graphs.length)} ${state}`), reindex: () => done.push('reindex') };
  const offered = (line: GraphListLine | undefined, gone: readonly Graph[] = []) =>
    graphKeys(line, gone, graphActions).map((key) => {
      key.run();
      return key.key;
    });
  assert.deepEqual(offered(undefined, [graph]), ['f']);
  assert.deepEqual(offered({ kind: 'section', key: 'Projects', title: 'Projects' }), []);
  assert.deepEqual(offered(group), ['x']);
  assert.deepEqual(offered({ ...group, busy: true }), []);
  assert.deepEqual(offered({ ...group, share: 1 }), []);
  assert.deepEqual(offered(one), ['x']);
  assert.deepEqual(offered({ ...one, graph: { ...graph, folder: '/work/a' } }), ['x', 'r']);
  assert.deepEqual(offered({ ...one, indexing: true }), []);
  assert.deepEqual(offered({ ...one, deleting: true }), []);
  assert.deepEqual(done, ['remove 1 gone', 'remove 1 gone', 'remove 1 gone', 'remove 1 gone', 'reindex']);
});

test('the columns of the code graphs', () => {
  const section: GraphListLine = { kind: 'section', key: 'Projects', title: 'Projects' };
  assert.deepEqual(cells(GRAPH_COLUMNS, section), [
    ['Projects', 'accent'],
    ['', undefined],
    ['', undefined],
    ['', 'warning'],
  ]);
  assert.deepEqual(
    GRAPH_COLUMNS.map((column) => column.text({ ...group, busy: true })),
    ['▸ Folder gone', '1 graph', '10 B', 'deleting…'],
  );
  assert.equal(GRAPH_COLUMNS[0]?.text({ ...group, open: true }), '▾ Folder gone');
  assert.equal(GRAPH_COLUMNS[0].tone?.(group), undefined);
  const states = [group, one, { ...one, twice: true }, { ...one, indexing: true }, { ...one, deleting: true }].map((line) => GRAPH_COLUMNS[3]?.text(line));
  assert.deepEqual(states, ['', '', 'indexed twice', 'indexing…', 'deleting…']);
  assert.deepEqual(
    GRAPH_COLUMNS.map((column) => column.text(one)),
    ['    a', '', '10 B', ''],
  );
  assert.deepEqual([graphDetail(group), graphDetail(one), graphDetail(section), graphDetail(undefined)], ['why', '/work/a', '', '']);
});
