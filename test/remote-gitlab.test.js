// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's channels for a paired phone (remote-gitlab.ts): each takes exactly the shapes the desktop
// takes, the changes a phone may ask for are the edits modules' own kinds, and the downloads stay on the desktop.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-gitlab'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

const REPO = '/code/widgets';
const SHA = 'c'.repeat(40);

// method → valid parameters
const VALID = {
  'get-gitlab-status': ['p1', REPO, { remote: 'origin' }],
  'get-gitlab-merge-requests': [
    'p1',
    REPO,
    {
      remote: 'origin',
      state: 'merged',
      page: 2,
      author: 'ann',
      assignee: 'None',
      reviewer: 'bob',
      labels: ['bug', 'p1'],
      milestone: '1.0',
      draft: 'no',
      target: 'main',
      search: 'login',
      sort: 'updated-asc',
    },
  ],
  'get-gitlab-merge-request': ['p1', REPO, { remote: 'origin', iid: 12, part: 'jobs', pipeline: 4_500_000_000 }],
  'get-gitlab-merge-request-candidates': ['p1', REPO, { remote: 'origin', kind: 'branches', query: 'rel' }],
  'edit-gitlab-merge-request': ['p1', REPO, { remote: 'origin', kind: 'merge', iid: 12, squash: true, sha: SHA }],
  'get-gitlab-issues': ['p1', REPO, { remote: 'origin', filter: { state: 'closed', labels: ['bug'], sort: 'title-asc' }, page: 3 }],
  'get-gitlab-issue': ['p1', REPO, { remote: 'origin', number: 7, page: 2 }],
  'get-gitlab-issue-candidates': ['p1', REPO, { remote: 'origin', kind: 'milestones', query: '1' }],
  'edit-gitlab-issue': ['p1', REPO, { remote: 'origin', kind: 'comment', number: 7, body: 'Thanks' }],
  'get-gitlab-pipelines': ['p1', REPO, { remote: 'origin', page: 2, status: 'failed', ref: 'main', source: 'push', username: 'ann' }],
  'get-gitlab-pipeline': ['p1', REPO, { remote: 'origin', pipelineId: 2_000_000_000_000 }],
  'get-gitlab-job': ['p1', REPO, { remote: 'origin', jobId: 9_000_000_001 }],
  'get-gitlab-job-log': ['p1', REPO, { remote: 'origin', jobId: 9_000_000_001 }],
  'edit-gitlab-pipelines': ['p1', REPO, { remote: 'origin', kind: 'retry-job', jobId: 9_000_000_001 }],
};
const CHANNELS = Object.keys(VALID);

function setup() {
  const calls = [];
  const registry = new Map(
    CHANNELS.map((channel) => [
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

const ok = { result: { ok: true } };

test('every GitLab channel is callable by a phone, and the downloads and the desktop-only forms are not', async () => {
  const { api, calls } = setup();
  for (const [method, params] of Object.entries(VALID)) {
    assert.deepEqual(await api.call(method, params), ok, method);
    assert.deepEqual(calls.at(-1), [method, ...params], method);
  }
  const capabilities = api.capabilities();
  for (const method of CHANNELS) assert.ok(capabilities.includes(method), method);
  for (const method of ['save-gitlab-job-log', 'save-gitlab-job-artifacts', 'get-gitlab-ci-file', 'get-gitlab-run-form', 'get-gitlab-pipelines-manage', 'get-gitlab-issue-templates']) {
    assert.ok(!capabilities.includes(method), method);
  }
});

test('the options may be left out, or sent empty', async () => {
  const { api } = setup();
  for (const method of ['get-gitlab-status', 'get-gitlab-merge-requests', 'get-gitlab-issues', 'get-gitlab-pipelines']) {
    assert.deepEqual(await api.call(method, ['p1', REPO]), ok, method);
    assert.deepEqual(await api.call(method, ['p1', REPO, null]), ok, method);
    assert.deepEqual(await api.call(method, ['p1', REPO, {}]), ok, method);
  }
  assert.deepEqual(await api.call('get-gitlab-merge-requests', ['p1', REPO, { draft: '', labels: null, remote: null }]), ok);
  assert.deepEqual(await api.call('get-gitlab-issues', ['p1', REPO, { filter: null }]), ok);
  assert.deepEqual(await api.call('get-gitlab-merge-request', ['p1', REPO, { iid: 3 }]), ok);
  assert.deepEqual(await api.call('get-gitlab-issue', ['p1', REPO, { number: 3 }]), ok);
  assert.deepEqual(await api.call('get-gitlab-issue-candidates', ['p1', REPO, { kind: 'users' }]), ok);
  assert.deepEqual(await api.call('get-gitlab-issue-candidates', ['p1', REPO, { kind: 'labels' }]), ok);
  for (const kind of ['labels', 'branches', 'templates']) assert.deepEqual(await api.call('get-gitlab-merge-request-candidates', ['p1', REPO, { kind }]), ok, kind);
});

test('a shape the desktop would not take never reaches it', async () => {
  const { api, calls } = setup();
  const refused = [
    ['get-gitlab-status', ['p1', 'relative/path']],
    ['get-gitlab-status', ['p1', REPO, { remote: '--upload-pack=x' }]],
    ['get-gitlab-status', ['p1', REPO, { remote: '' }]],
    ['get-gitlab-status', ['p1', REPO, { extra: true }]],
    ['get-gitlab-status', ['p1', REPO, [], 'extra']],
    ['get-gitlab-merge-requests', ['p1', REPO, { state: 'locked' }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { page: 0 }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { page: 10_001 }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { page: 1.5 }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { labels: new Array(21).fill('x') }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { labels: 'bug' }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { author: 'x'.repeat(256) }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { search: 'x'.repeat(201) }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { sort: 'size-desc' }]],
    ['get-gitlab-merge-requests', ['p1', REPO, { draft: true }]],
    ['get-gitlab-merge-request', ['p1', REPO, { iid: '12' }]],
    ['get-gitlab-merge-request', ['p1', REPO, { iid: 0 }]],
    ['get-gitlab-merge-request', ['p1', REPO, { iid: 2_000_000_001 }]],
    ['get-gitlab-merge-request', ['p1', REPO, { part: 'raw' }]],
    ['get-gitlab-merge-request', ['p1', REPO, { pipeline: 1.5 }]],
    ['get-gitlab-merge-request', ['p1', REPO, { pipeline: -1 }]],
    ['get-gitlab-merge-request', ['p1', REPO, 5]],
    ['get-gitlab-merge-request-candidates', ['p1', REPO, { kind: 'pipelines' }]],
    ['get-gitlab-merge-request-candidates', ['p1', REPO, { query: 'x' }]],
    ['get-gitlab-merge-request-candidates', ['p1', REPO, { kind: 'labels', query: 'x'.repeat(201) }]],
    ['edit-gitlab-merge-request', ['p1', REPO, { kind: 'nope' }]],
    ['edit-gitlab-merge-request', ['p1', REPO, { kind: 'close', iid: 12, extra: 1 }]],
    ['edit-gitlab-merge-request', ['p1', REPO, { kind: 'close', iid: 12, remote: '-x' }]],
    ['edit-gitlab-merge-request', ['p1', REPO, { kind: 'approve', iid: 12, sha: 'main' }]],
    ['edit-gitlab-merge-request', ['p1', REPO, { kind: 'note-delete', iid: 12, noteId: 3 }]],
    ['edit-gitlab-merge-request', ['p1', REPO, 'close']],
    ['edit-gitlab-merge-request', ['p1', REPO, ['close']]],
    ['get-gitlab-issues', ['p1', REPO, { filter: { state: 'merged' } }]],
    ['get-gitlab-issues', ['p1', REPO, { filter: [] }]],
    ['get-gitlab-issues', ['p1', REPO, { filter: 'bug' }]],
    ['get-gitlab-issues', ['p1', REPO, { page: 0 }]],
    ['get-gitlab-issue', ['p1', REPO, {}]],
    ['get-gitlab-issue', ['p1', REPO, { number: '7' }]],
    ['get-gitlab-issue-candidates', ['p1', REPO, { kind: 'branches' }]],
    ['edit-gitlab-issue', ['p1', REPO, { kind: 'delete', number: 7 }]],
    ['edit-gitlab-issue', ['p1', REPO, { kind: 'comment', number: 7, body: 'x', surprise: 1 }]],
    ['get-gitlab-pipelines', ['p1', REPO, { page: 0 }]],
    ['get-gitlab-pipelines', ['p1', REPO, { status: 3 }]],
    ['get-gitlab-pipelines', ['p1', REPO, { extra: 1 }]],
    ['get-gitlab-pipeline', ['p1', REPO, {}]],
    ['get-gitlab-pipeline', ['p1', REPO, { pipelineId: '5' }]],
    ['get-gitlab-job', ['p1', REPO, { jobId: 1.5 }]],
    ['get-gitlab-job-log', ['p1', REPO, { jobId: 0 }]],
    ['get-gitlab-job-log', ['p1', REPO, { jobId: '5/../../x' }]],
    ['edit-gitlab-pipelines', ['p1', REPO, { kind: 'retry-job' }]],
    ['edit-gitlab-pipelines', ['p1', REPO, { kind: 'run', ref: '-x' }]],
    ['edit-gitlab-pipelines', ['p1', REPO, { kind: 'cancel-pipeline', pipelineId: 5, remote: 7 }]],
  ];
  for (const [method, params] of refused) {
    assert.match((await api.call(method, params)).error, /Wrong parameter|Wrong parameters/, `${method} ${JSON.stringify(params)}`);
  }
  assert.equal(calls.length, 0);
});

test('every kind of change the desktop makes, a phone may ask for', async () => {
  const { api } = setup();
  const merge = {
    comment: { iid: 12, body: 'Looks good' },
    reply: { iid: 12, discussionId: 'a1b2c3d4e5', body: 'Done' },
    resolve: { iid: 12, discussionId: 'a1b2c3d4e5' },
    unresolve: { iid: 12, discussionId: 'a1b2c3d4e5' },
    'note-edit': { iid: 12, noteId: 3, body: 'x' },
    'note-delete': { iid: 12, noteId: 3, confirmed: true },
    title: { iid: 12, title: 'New title' },
    description: { iid: 12, description: 'Text' },
    draft: { iid: 12, title: 'T', draft: true },
    close: { iid: 12 },
    reopen: { iid: 12 },
    approve: { iid: 12, sha: SHA },
    unapprove: { iid: 12 },
    merge: { iid: 12, whenPipelineSucceeds: true, removeSourceBranch: true },
    rebase: { iid: 12, skipCi: true },
    assignees: { iid: 12, userIds: [1] },
    reviewers: { iid: 12, userIds: [] },
    labels: { iid: 12, add: ['bug'], remove: [] },
    milestone: { iid: 12, milestoneId: 0 },
    create: { sourceBranch: 'fix', targetBranch: 'main', title: 'Fix' },
  };
  for (const [kind, fields] of Object.entries(merge)) {
    assert.deepEqual(await api.call('edit-gitlab-merge-request', ['p1', REPO, { kind, ...fields }]), ok, kind);
  }
  const issue = {
    create: { title: 'A bug' },
    title: { number: 7, title: 'T' },
    body: { number: 7, body: 'B' },
    close: { number: 7 },
    reopen: { number: 7 },
    labels: { number: 7, add: ['bug'], remove: [] },
    assignees: { number: 7, assigneeIds: ['1'] },
    milestone: { number: 7 },
    'due-date': { number: 7, dueDate: '2026-01-31' },
    confidential: { number: 7, confidential: true },
    lock: { number: 7 },
    unlock: { number: 7 },
    comment: { number: 7, body: 'x' },
    'comment-edit': { number: 7, noteId: 3, body: 'x' },
    'comment-delete': { number: 7, noteId: 3 },
    react: { number: 7, name: 'thumbsup' },
    unreact: { number: 7, awardId: 4 },
    delete: { number: 7, confirmed: true },
  };
  for (const [kind, fields] of Object.entries(issue)) {
    assert.deepEqual(await api.call('edit-gitlab-issue', ['p1', REPO, { kind, ...fields }]), ok, kind);
  }
  const pipelines = {
    run: { ref: 'main', variables: [{ key: 'A', value: '1' }] },
    'retry-pipeline': { pipelineId: 5 },
    'cancel-pipeline': { pipelineId: 5 },
    'delete-pipeline': { pipelineId: 5 },
    'retry-job': { jobId: 6 },
    'cancel-job': { jobId: 6 },
    'play-job': { jobId: 6 },
    'erase-job': { jobId: 6 },
    'delete-artifacts': { jobId: 6 },
    'schedule-create': { description: 'Nightly', ref: 'main', cron: '0 3 * * *' },
    'schedule-edit': { scheduleId: 2, active: false },
    'schedule-take-ownership': { scheduleId: 2 },
    'schedule-run': { scheduleId: 2 },
    'schedule-delete': { scheduleId: 2 },
    'environment-stop': { environmentId: 3 },
  };
  for (const [kind, fields] of Object.entries(pipelines)) {
    assert.deepEqual(await api.call('edit-gitlab-pipelines', ['p1', REPO, { kind, ...fields }]), ok, kind);
  }
});
