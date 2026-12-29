// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of the code graphs says (shared/src/graph-groups.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { freeable, graphSplit, noGraphsText } = require(srcPaths.file('shared/src/graph-groups'));

const usage = (change) => ({ ok: true, measuring: false, measuredAt: 1, graphs: null, totalBytes: null, error: null, ...change });
const graph = (name, state) => ({ name, path: `/work/${name}`, bytes: 10, state, projectId: null, projectName: null, folder: null });

test('without graphs the card says why', () => {
  assert.equal(noGraphsText(null), 'Measuring the code graphs…');
  assert.equal(noGraphsText(usage({ measuring: true })), 'Measuring the code graphs…');
  assert.equal(noGraphsText(usage({ graphs: [] })), 'There are no code graphs on the computer.');
  assert.match(noGraphsText(usage({ error: { code: 'cbm-missing', message: 'gone' } })), /codebase-memory-mcp is not installed on the computer/);
  assert.equal(noGraphsText(usage({ error: { code: null, message: 'It is busy' } })), 'Could not read the code graphs: It is busy');
});

test('only the graphs whose folder is gone are freed at once', () => {
  assert.deepEqual(
    freeable([graph('a', 'gone'), graph('b', 'loose'), graph('c', 'project'), graph('d', 'gone')]).map((one) => one.name),
    ['a', 'd'],
  );
});

test('the bar has a part for each state that has graphs', () => {
  assert.deepEqual(graphSplit([graph('a', 'gone'), graph('b', 'project'), graph('c', 'project')]), [
    { state: 'project', label: 'In your projects', bytes: 20, count: 2 },
    { state: 'gone', label: 'Folder gone', bytes: 10, count: 1 },
  ]);
});

const { bytesOf, countOf, deleteQuestion, graphTitle, groupGraphs, indexedTwice, notDeleted, withGraphs } = require(srcPaths.file('shared/src/graph-groups'));
const { COLORS } = require(srcPaths.file('shared/src/usage-chart'));

const at = (path, state, bytes, project = {}) => ({ name: path, path, bytes, state, projectId: null, projectName: null, folder: null, ...project });
const WHAT_GOES = 'The index goes, with any architecture decisions (ADR) saved in it. Your files are not touched.';

test('a graph is named after its folder, on Windows too, and a folder with two graphs is found', () => {
  assert.equal(graphTitle({ path: '/work/api' }), 'api');
  assert.equal(graphTitle({ path: 'C:\\work\\web\\' }), 'web');
  assert.equal(graphTitle({ path: '/' }), '/');
  assert.deepEqual([...indexedTwice([at('/work/a', 'loose', 1), at('/work/b', 'loose', 1), at('/work/a', 'loose', 1)])], ['/work/a']);
  assert.deepEqual([bytesOf([]), bytesOf([at('/a', 'gone', 2), at('/b', 'gone', 3)])], [0, 5]);
  assert.deepEqual([countOf(1), countOf(3)], ['1 graph', '3 graphs']);
});

test('the graphs to review come first, then the projects, the largest first', () => {
  const ONE = { projectId: 'p1', projectName: 'One' };
  const api = at('/work/one/api', 'project', 5, ONE);
  const web = at('/work/one/web', 'project', 10, ONE);
  const two = at('/work/two', 'project', 50, { projectId: 'p2', projectName: 'Two' });
  const gone = at('/work/old', 'gone', 3);
  const loose = at('/work/free', 'loose', 2);
  assert.deepEqual(groupGraphs([api, two, web, gone, loose]), {
    review: [
      { key: 'gone', title: 'Folder gone', note: 'The folder is no longer on this computer, so nothing uses its graph', state: 'gone', graphs: [gone], bytes: 3 },
      { key: 'loose', title: 'Not in a project', note: 'The folder is there, but no project has it', state: 'loose', graphs: [loose], bytes: 2 },
    ],
    projects: [
      { key: 'project:p2', title: 'Two', note: 'two', state: 'project', graphs: [two], bytes: 50 },
      { key: 'project:p1', title: 'One', note: 'api, web', state: 'project', graphs: [api, web], bytes: 15 },
    ],
    bytes: { project: 65, loose: 2, gone: 3 },
  });
  assert.deepEqual(groupGraphs([]), { review: [], projects: [], bytes: { project: 0, loose: 0, gone: 0 } });
});

test('the graphs come out of the other files on the disk ring, or of all that is used', () => {
  const slice = (key, bytes) => ({ key, kind: 'used', label: key, bytes, color: '#000' });
  const slices = [slice('projects', 100), slice('other-files', 50)];
  assert.equal(withGraphs(slices, null), slices);
  assert.equal(withGraphs(slices, 0), slices);
  const graphs = (bytes) => ({ key: 'graphs', kind: 'used', label: 'Code graphs', bytes, color: COLORS.app });
  assert.deepEqual(withGraphs(slices, 20), [graphs(20), slices[0], { ...slices[1], label: 'Other files', bytes: 30 }]);
  assert.deepEqual(withGraphs([slice('used', 5)], 20), [graphs(5), { ...slice('used', 0), label: 'Other files' }]);
});

test('a delete asks with what comes back, for one graph and for more', () => {
  const size = (bytes) => `${bytes} B`;
  assert.deepEqual(deleteQuestion([at('/work/old', 'gone', 3)], 'gone', size), {
    title: 'Delete the code graph of “old” and free 3 B?',
    text: `Its folder is no longer on this computer, so nothing uses it.\n\n${WHAT_GOES}`,
  });
  assert.deepEqual(deleteQuestion([at('/a', 'loose', 2), at('/b', 'loose', 3)], 'loose', size), {
    title: 'Delete 2 code graphs and free 5 B?',
    text: `Each one comes back when its folder is indexed again.\n\n${WHAT_GOES}`,
  });
});

test('what a delete could not do is said graph by graph', () => {
  const done = { ok: true, deleted: ['c'], freedBytes: 1, failed: [], skipped: [] };
  assert.equal(notDeleted({ ok: false, error: 'It is busy' }, 2), 'It is busy');
  assert.equal(notDeleted(done, 1), '');
  assert.equal(notDeleted({ ...done, failed: [{ name: 'a', error: 'locked' }], skipped: ['b'] }, 3), '2 of 3 code graphs could not be deleted.\n\na: locked\nb: it changed in the meantime');
});
