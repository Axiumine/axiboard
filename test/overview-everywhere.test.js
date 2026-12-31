// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// everywhere.ts: what waits in every project, in one list.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { everyNeed, isKnown, PROJECT_NEEDS, PROJECT_NEEDS_AND_WAITING } = require('../shared/src/overview/everywhere');

const NOW = Date.parse('2026-12-31T12:00:00Z');
const ready = (value) => ({ state: 'ready', value, readAt: NOW });
const waits = (sessionId, projectId, more = {}) => ({ sessionId, session: `Session ${sessionId}`, projectId, kind: 'attention', ...more });
const shop = (sources = {}) => ({ id: 'shop', name: 'Shop', sources });
const api = (sources = {}) => ({ id: 'api', name: 'API', sources });
const told = (needs) => needs.map(({ project, projectId, row }) => [projectId, project, row.text]);

test('a permission comes first, then what waits for longest, each with its project; those of no project are there too', () => {
  const waiting = ready({ items: [waits('a', 'shop', { askedAt: NOW - 1000 }), waits('b', 'api', { askedAt: NOW - 9000 }), waits('c', null), waits('d', 'archived'), waits('e', 'api', { kind: 'permission' })] });
  assert.deepEqual(told(everyNeed([shop(), api()], waiting, NOW)), [
    ['api', 'API', 'Session e'],
    ['api', 'API', 'Session b'],
    ['shop', 'Shop', 'Session a'],
    [null, '', 'Session c'],
    [null, '', 'Session d'],
  ]);
});

test('a computer that does not read them all at once says those of each project', () => {
  const projects = [shop({ waiting: ready({ items: [waits('a')] }) }), api()];
  assert.deepEqual(told(everyNeed(projects, undefined, NOW)), [['shop', 'Shop', 'Session a']]);
  assert.equal(isKnown(projects, undefined), false);
  assert.equal(isKnown([projects[0]], undefined), true);
});

test('they are known once read, and stay known when a later read fails', () => {
  assert.equal(isKnown([], ready({ items: [] })), true);
  assert.equal(isKnown([], { state: 'error', message: 'no' }), false);
  const failed = { state: 'error', message: 'no', last: { value: { items: [waits('a', 'shop')] }, readAt: NOW } };
  assert.equal(isKnown([], failed), true);
  assert.equal(everyNeed([shop()], failed, NOW).length, 1);
  assert.deepEqual(everyNeed([shop()], { state: 'error', message: 'no' }, NOW), []);
});

test('a permission that can be read whole is allowed or denied from its row', () => {
  const call = { callId: 'c1', tool: 'Bash', text: 'npm test' };
  const [{ row }] = everyNeed([shop()], ready({ items: [waits('a', 'shop', { kind: 'permission', call })] }), NOW);
  assert.equal(row.detail, 'Bash: npm test');
  assert.deepEqual(row.buttons, [
    { label: 'Deny', action: { op: 'answer-permission', sessionId: 'a', callId: 'c1', yes: false } },
    { label: 'Allow', action: { op: 'answer-permission', sessionId: 'a', callId: 'c1', yes: true } },
  ]);
});

test('a project that reads its needs one by one asks for the permissions and questions first', () => {
  assert.deepEqual(PROJECT_NEEDS_AND_WAITING, ['waiting', ...PROJECT_NEEDS]);
});
