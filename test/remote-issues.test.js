// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GH Issues view's channels for a paired phone (remote-issues.ts): each takes exactly the shapes the desktop takes,
// and the changes a phone may ask for are the edits module's own kinds.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-issues'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

const REPO = '/code/widgets';
const ok = { result: { ok: true } };

function setup() {
  const calls = [];
  const handler = (channel) => ({
    fn: (_e, ...args) => {
      calls.push([channel, ...args]);
      return { ok: true };
    },
  });
  return { api: createRemoteApi({ getHandler: handler }), calls };
}

test('a phone may list the issues, open one and change it', async () => {
  const { api, calls } = setup();
  const valid = [
    ['get-issues', ['p1', REPO]],
    ['get-issues', ['p1', REPO, null]],
    ['get-issues', ['p1', REPO, { remote: 'origin', query: 'is:closed label:"good first issue"', after: 'Y3Vyc29yOjMw' }]],
    ['get-issue', ['p1', REPO, { number: 7 }]],
    ['get-issue', ['p1', REPO, { remote: 'origin', number: 7, after: 'Y3Vyc29yOjUw' }]],
    ['edit-issue', ['p1', REPO, { remote: 'origin', kind: 'comment', issueId: 'I_kwDO1', body: 'Thanks' }]],
    ['edit-issue', ['p1', REPO, { remote: null, kind: 'close', issueId: 'I_kwDO1', reason: 'NOT_PLANNED' }]],
    ['edit-issue', ['p1', REPO, { kind: 'reopen', issueId: 'I_kwDO1' }]],
    ['get-issue-candidates', ['p1', REPO, { remote: 'origin', kind: 'labels', query: 'bug' }]],
    ['get-issue-templates', ['p1', REPO]],
    ['get-issue-templates', ['p1', REPO, { remote: 'origin' }]],
  ];
  for (const [method, params] of valid) {
    assert.deepEqual(await api.call(method, params), ok, `${method} ${JSON.stringify(params)}`);
    assert.deepEqual(calls.at(-1), [method, ...params]);
  }
});

test('a shape the desktop would not take never reaches it', async () => {
  const { api, calls } = setup();
  const refused = [
    ['get-issues', ['p1', 'relative/path']],
    ['get-issues', ['p1', REPO, { query: 'x'.repeat(301) }]],
    ['get-issues', ['p1', REPO, { remote: '--upload-pack=x' }]],
    ['get-issues', ['p1', REPO, { extra: true }]],
    ['get-issue', ['p1', REPO]],
    ['get-issue', ['p1', REPO, { number: 0 }]],
    ['get-issue', ['p1', REPO, { number: 1.5 }]],
    ['get-issue', ['p1', REPO, { number: 1e9 }]],
    ['edit-issue', ['p1', REPO, 'close']],
    ['get-issue-candidates', ['p1', REPO]],
    ['get-issue-candidates', ['p1', REPO, { kind: 'branches' }]],
    ['get-issue-templates', ['p1', REPO, { path: 'x' }]],
    ['edit-issue', ['p1', REPO, { kind: 'nope', issueId: 'I_kwDO1' }]],
    ['edit-issue', ['p1', REPO, { kind: 'close', issueId: 'I_kwDO1', reason: 'BORED' }]],
    ['edit-issue', ['p1', REPO, { kind: 'reopen', issueId: 'I_kwDO1', remote: '-x' }]],
  ];
  for (const [method, params] of refused) {
    const answer = await api.call(method, params);
    assert.ok(answer.error, `${method} ${JSON.stringify(params)}`);
  }
  assert.equal(calls.length, 0);
});

test('a phone may ask which services the repositories are on', async () => {
  const { api, calls } = setup();
  assert.deepEqual(await api.call('get-project-forges', ['p1']), ok);
  assert.deepEqual(await api.call('get-project-forges', ['p1', { fresh: true }]), ok);
  assert.ok((await api.call('get-project-forges', ['p1', { fresh: 'yes' }])).error);
  assert.ok((await api.call('get-project-forges', ['p1', { folder: REPO }])).error);
  assert.equal(calls.length, 2);
});
