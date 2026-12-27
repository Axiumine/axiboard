// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { isOwner } = require(srcPaths.file('remote-process-usage'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

const SESSION = { kind: 'session', id: 'abc-123' };
const TASK = { kind: 'task', projectPath: '/code/app', label: 'dev' };

// method → valid parameters
const VALID = {
  'get-process-usage': [],
  'stop-owner': [SESSION],
  'kill-owned-process': [TASK, 4242, true],
  'force-stop-owner': [TASK],
  'get-project-disk-usage': [true],
  'get-disk-folder-children': ['/code/app', true, 110],
  'get-graph-usage': [true],
  'delete-graphs': ['gone', ['code-app', 'code-old']],
  'reindex-graph': ['code-app'],
};

function setup() {
  const calls = [];
  const registry = new Map(
    Object.keys(VALID).map((channel) => [
      channel,
      {
        fn: (_e, ...args) => {
          calls.push([channel, ...args]);
          return { ok: true };
        },
      },
    ]),
  );
  return { api: createRemoteApi({ getHandler: (channel) => registry.get(channel) || null }), calls };
}

test('every Task Manager channel is callable by a phone', async () => {
  const { api, calls } = setup();
  for (const [method, params] of Object.entries(VALID)) {
    assert.deepEqual(await api.call(method, params), { result: { ok: true } }, method);
    assert.deepEqual(calls.at(-1), [method, ...params], method);
  }
  assert.deepEqual(await api.call('kill-owned-process', [SESSION, 7]), { result: { ok: true } }, 'force is optional');
  assert.deepEqual(await api.call('get-disk-folder-children', ['/code/app']), { result: { ok: true } }, 'again and the limit are optional');
  assert.deepEqual(await api.call('get-graph-usage', []), { result: { ok: true } }, 'force is optional');
  for (const method of Object.keys(VALID)) assert.ok(api.capabilities().includes(method), method);
});

test('an owner names a session or a task, and carries nothing else', () => {
  assert.equal(isOwner(SESSION), true);
  assert.equal(isOwner(TASK), true);
  assert.equal(isOwner({ ...SESSION, pid: 1 }), false, 'a root pid never comes from the phone');
  assert.equal(isOwner({ ...TASK, rssBytes: 5 }), false);
  assert.equal(isOwner({ kind: 'session', id: '' }), false);
  assert.equal(isOwner({ kind: 'task', projectPath: '/code/app' }), false);
  assert.equal(isOwner({ kind: 'process', id: 'x' }), false);
  assert.equal(isOwner(null), false);
  assert.equal(isOwner(['session']), false);
});

test('wrong parameters are refused before the handler runs', async () => {
  const { api, calls } = setup();
  const refused = [
    ['stop-owner', [{ kind: 'session', id: 'x', pid: 1 }]],
    ['stop-owner', []],
    ['kill-owned-process', [SESSION, '42']],
    ['kill-owned-process', [SESSION, -1]],
    ['kill-owned-process', [SESSION, 1.5]],
    ['kill-owned-process', [SESSION, 42, 'yes']],
    ['force-stop-owner', [SESSION, 'extra']],
    ['get-process-usage', ['extra']],
    ['get-disk-folder-children', []],
    ['get-disk-folder-children', ['']],
    ['get-disk-folder-children', ['/code/app', 'yes']],
    ['get-disk-folder-children', ['/code/app', false, 0]],
    ['get-disk-folder-children', ['/code/app', false, 1.5]],
    ['get-disk-folder-children', ['/code/app', false, 100_001]],
    ['get-graph-usage', ['yes']],
    ['delete-graphs', ['gone']],
    ['delete-graphs', ['all', ['code-app']]],
    ['delete-graphs', ['gone', []]],
    ['delete-graphs', ['gone', 'code-app']],
    ['delete-graphs', ['gone', ['code-app', 7]]],
    ['delete-graphs', ['gone', Array.from({ length: 1001 }, (_, i) => `g${i}`)]],
    ['reindex-graph', []],
    ['reindex-graph', ['']],
  ];
  for (const [method, params] of refused) {
    const answer = await api.call(method, params);
    assert.ok(answer.error, `${method} ${JSON.stringify(params)}`);
  }
  assert.equal(calls.length, 0);
});
