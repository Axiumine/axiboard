// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The IDE diffs that wait for an answer (shared/src/ide-diffs.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { applyDiffEvent, diffsFrom } = require(srcPaths.file('shared/src/ide-diffs'));

const data = (name) => ({ oldFilePath: `/code/app/${name}`, oldContent: 'a\n', newContent: 'b\n', tabName: name });

test('pending diffs come from the list, then follow the events', () => {
  let diffs = diffsFrom([{ sessionId: 's1', diffId: 'd1', ...data('one.ts'), openedAt: 1 }]);
  assert.deepEqual(Object.keys(diffs), ['d1']);
  assert.equal(diffs.d1.openedAt, 1);
  diffs = applyDiffEvent(diffs, 'mcp-open-diff', ['s1', 'd2', data('two.ts')]);
  diffs = applyDiffEvent(diffs, 'mcp-open-diff', ['s2', 'd3', data('three.ts')]);
  assert.equal(diffs.d2.sessionId, 's1');
  assert.equal(diffs.d2.oldFilePath, '/code/app/two.ts');
  diffs = applyDiffEvent(diffs, 'mcp-diff-resolved', ['s1', 'd1', 'accept']);
  diffs = applyDiffEvent(diffs, 'mcp-close-tab', ['s1', 'd2']);
  assert.deepEqual(Object.keys(diffs), ['d3']);
  diffs = applyDiffEvent(diffs, 'session-forked', ['s2', 's2-fork']);
  assert.equal(diffs.d3.sessionId, 's2-fork');
  diffs = applyDiffEvent(diffs, 'mcp-open-diff', ['s2-fork', 'd4', data('four.ts')]);
  diffs = applyDiffEvent(diffs, 'mcp-close-all-diffs', ['s2-fork']);
  assert.deepEqual(diffs, {});
});

test('a session that exits takes its diffs with it; other events change nothing', () => {
  const diffs = applyDiffEvent({}, 'mcp-open-diff', ['s1', 'd1', data('one.ts')]);
  assert.equal(applyDiffEvent(diffs, 'cli-busy-state', ['s1', true]), diffs);
  assert.deepEqual(applyDiffEvent(diffs, 'process-exited', ['s1', 0]), {});
});

test('what is not a diff is left out, and what has no text has an empty one', () => {
  assert.deepEqual(diffsFrom('no list'), {});
  assert.deepEqual(diffsFrom([null, 7, { sessionId: 's1' }, { diffId: 'd1' }]), {});
  assert.deepEqual(diffsFrom([{ sessionId: 's1', diffId: 'd1' }]).d1, { sessionId: 's1', diffId: 'd1', oldFilePath: '', oldContent: '', newContent: '', tabName: '' });
  const none = {};
  assert.equal(applyDiffEvent(none, 'mcp-open-diff', ['s1', 'd1', null]), none);
  assert.equal(applyDiffEvent(none, 'mcp-open-diff', ['s1', 2, {}]), none);
});

test('a session that got another id keeps its diffs', () => {
  const diffs = applyDiffEvent({}, 'mcp-open-diff', ['s1', 'd1', data('one.ts')]);
  assert.equal(applyDiffEvent(diffs, 'session-detected', ['s9', 's2']), diffs);
  assert.equal(applyDiffEvent(diffs, 'session-detected', ['s1', 3]), diffs);
  assert.equal(applyDiffEvent(diffs, 'session-detected', ['s1', 's2']).d1.sessionId, 's2');
});

test('a diff that is not there closes nothing, and another session keeps its own', () => {
  let diffs = applyDiffEvent({}, 'mcp-open-diff', ['s1', 'd1', data('one.ts')]);
  diffs = applyDiffEvent(diffs, 'mcp-open-diff', ['s2', 'd2', data('two.ts')]);
  assert.equal(applyDiffEvent(diffs, 'mcp-close-tab', ['s1', 'd9']), diffs);
  const forked = applyDiffEvent(diffs, 'session-forked', ['s1', 's3']);
  assert.equal(forked.d1.sessionId, 's3');
  assert.equal(forked.d2, diffs.d2);
});
