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
