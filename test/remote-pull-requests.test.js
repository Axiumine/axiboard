// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

require(srcPaths.file('remote-pull-requests'));
const { createRemoteApi } = require(srcPaths.file('remote-api'));

const REPO = '/code/widgets';
const HEAD = 'b'.repeat(40);

// method → valid parameters
const VALID = {
  'get-pull-requests': ['p1', REPO, { remote: 'origin' }],
  'get-pull-requests-page': ['p1', REPO, { remote: 'upstream', states: ['CLOSED', 'MERGED'], first: 10, after: 'Y3Vyc29yOjEw' }],
  'get-pull-request-files': ['p1', REPO, { number: 7 }],
  'run-pull-request-action': ['p1', REPO, { remote: 'origin', number: 7, action: 'merge', method: 'squash', deleteBranch: true, headOid: HEAD }],
  'get-pull-request-conversation': ['p1', REPO, { remote: 'origin', number: 7, after: 'Y3Vyc29yOjEw' }],
  'get-pull-request-commits': ['p1', REPO, { number: 7 }],
  'get-pull-request-commit-files': ['p1', REPO, { sha: HEAD }],
  'get-pull-conflicts': ['p1', REPO, { forge: 'github', remote: 'origin', number: 7, base: 'main' }],
  'resolve-pull-conflicts': [
    'p1',
    REPO,
    {
      forge: 'github',
      remote: 'origin',
      number: 7,
      base: 'main',
      commits: { base: HEAD, head: 'c'.repeat(64) },
      files: [
        { path: 'a.ts', blocks: ['ours', 'theirs', 'both', { text: 'mine\n' }] },
        { path: 'logo.png', side: 'theirs' },
      ],
    },
  ],
  'get-pull-request-texts': ['p1', REPO, { remote: 'origin', numbers: [7, 8] }],
  'get-overlapping-pulls': ['p1', REPO, { forge: 'gitlab', remote: 'origin', number: 7 }],
  'get-pull-request-file-diff': ['p1', REPO, { remote: 'origin', number: 7, path: 'prompts/a.txt', oldPath: null, status: 'modified' }],
  'get-pull-request-checks': ['p1', REPO, { number: 7 }],
  'get-pull-request-job-log': ['p1', REPO, { jobId: 131772433205 }],
  'get-pull-request-viewed': ['p1', REPO, { number: 7 }],
  'get-pull-request-branches': ['p1', REPO, { query: 'rel' }],
  'get-pull-request-candidates': ['p1', REPO, { kind: 'labels', query: '' }],
  'render-pull-request-markdown': ['p1', REPO, { text: 'Hi **there**' }],
  'edit-pull-request': ['p1', REPO, { remote: 'origin', kind: 'title', pullRequestId: 'PR_kwDOAAAB', title: 'A better title' }],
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

test('every pull request channel is callable by a phone', async () => {
  const { api, calls } = setup();
  for (const [method, params] of Object.entries(VALID)) {
    assert.deepEqual(await api.call(method, params), { result: { ok: true } }, method);
    assert.deepEqual(calls.at(-1), [method, ...params], method);
  }
  // The list's options may be left out, and so may a page's cursor.
  assert.deepEqual(await api.call('get-pull-requests', ['p1', REPO]), { result: { ok: true } });
  assert.deepEqual(await api.call('get-pull-requests-page', ['p1', REPO, { states: ['MERGED'] }]), { result: { ok: true } });
  for (const action of ['draft', 'ready', 'close', 'reopen']) {
    assert.deepEqual(await api.call('run-pull-request-action', ['p1', REPO, { number: 7, action }]), { result: { ok: true } }, action);
  }
  // Every kind of change the desktop takes, a phone may send.
  for (const params of [
    { kind: 'comment', pullRequestId: 'PR_1', body: 'Thanks' },
    { kind: 'comment-edit', type: 'review-comment', id: 'PRRC_1', body: 'Fixed' },
    { kind: 'react', subjectId: 'IC_1', content: 'HEART' },
    { kind: 'review', pullRequestId: 'PR_1', event: 'APPROVE' },
    { kind: 'base', pullRequestId: 'PR_1', base: 'release/2.0' },
    { kind: 'labels', pullRequestId: 'PR_1', add: ['L_1'], remove: [] },
    { kind: 'rerun-job', jobId: 131772433205 },
  ])
    assert.deepEqual(await api.call('edit-pull-request', ['p1', REPO, params]), { result: { ok: true } }, params.kind);
  assert.deepEqual(await api.call('get-pull-request-branches', ['p1', REPO]), { result: { ok: true } });
  // A commit's file, renamed.
  assert.deepEqual(await api.call('get-pull-request-file-diff', ['p1', REPO, { sha: HEAD, path: 'b.txt', oldPath: 'a.txt', status: 'renamed' }]), { result: { ok: true } });
  const capabilities = api.capabilities();
  for (const method of CHANNELS) assert.ok(capabilities.includes(method), method);
});

test('wrong parameters are refused before the handler runs', async () => {
  const { api, calls } = setup();
  const act = (patch) => ['p1', REPO, { number: 7, action: 'merge', method: 'merge', ...patch }];
  const refused = [
    ['get-pull-requests', ['p1', 'code/widgets']],
    ['get-pull-requests', ['p1', REPO, { remote: '--upload-pack=x' }]],
    ['get-pull-requests', ['p1', REPO, { surprise: 1 }]],
    ['get-pull-requests-page', ['p1', REPO, { states: ['OPEN'] }]],
    ['get-pull-requests-page', ['p1', REPO, { states: [] }]],
    ['get-pull-requests-page', ['p1', REPO, {}]],
    ['get-pull-requests-page', ['p1', REPO, { states: ['CLOSED'], first: 500 }]],
    ['get-pull-request-files', ['p1', REPO, { number: '7' }]],
    ['get-pull-request-files', ['p1', REPO, { number: 0 }]],
    ['run-pull-request-action', act({ action: 'lock' })],
    ['run-pull-request-action', act({ method: 'octopus' })],
    ['run-pull-request-action', act({ headOid: 'main' })],
    ['run-pull-request-action', act({ deleteBranch: 'yes' })],
    ['run-pull-request-action', act({ admin: true })],
    ['run-pull-request-action', ['p1', REPO, { action: 'close' }]],
    ['run-pull-request-action', ['p1', REPO, { number: 7, action: 'close' }, 'extra']],
    ['get-pull-request-conversation', ['p1', REPO, { number: 7, full: true }]],
    ['get-pull-request-commit-files', ['p1', REPO, { sha: 'main' }]],
    ['get-pull-conflicts', ['p1', REPO, { forge: 'github', number: 7 }]],
    ['get-pull-conflicts', ['p1', REPO, { forge: 'github', number: 7, base: '--output=x' }]],
    ['get-pull-conflicts', ['p1', REPO, { forge: 'bitbucket', number: 7, base: 'main' }]],
    ['get-pull-request-file-diff', ['p1', REPO, { number: 7 }]],
    ...[
      { files: [] },
      { files: undefined },
      { files: [{ path: 'a.ts' }] },
      { files: [{ path: '', side: 'ours' }] },
      { files: [{ path: 'a.ts', side: 'both' }] },
      { files: [{ path: 'a.ts', side: 'ours', blocks: ['ours'] }] },
      { files: [{ path: 'a.ts', blocks: [] }] },
      { files: [{ path: 'a.ts', blocks: [{ text: 1 }] }] },
      { files: [{ path: 'a.ts', blocks: [{ text: 'x'.repeat(1024 * 1024 + 1) }] }] },
      { files: Array.from({ length: 101 }, () => ({ path: 'a.ts', side: 'ours' })) },
      { commits: { base: HEAD } },
      { commits: { base: 'main', head: HEAD } },
      { base: '--upload-pack=x' },
      { remote: '-x' },
      { force: true },
    ].map((more) => ['resolve-pull-conflicts', ['p1', REPO, { ...VALID['resolve-pull-conflicts'][2], ...more }]]),
    ['get-pull-request-texts', ['p1', REPO]],
    ['get-pull-request-texts', ['p1', REPO, { numbers: [] }]],
    ['get-pull-request-texts', ['p1', REPO, { numbers: Array.from({ length: 21 }, (_, at) => at + 1) }]],
    ['get-pull-request-texts', ['p1', REPO, { numbers: ['7'] }]],
    ['get-overlapping-pulls', ['p1', REPO, { number: 7 }]],
    ['get-overlapping-pulls', ['p1', REPO, { forge: 'bitbucket', number: 7 }]],
    ['get-overlapping-pulls', ['p1', REPO, { forge: 'github', number: 7, remote: '--upload-pack=x' }]],
    ['get-pull-request-file-diff', ['p1', REPO, { sha: 'main', path: 'a.txt' }]],
    ['get-pull-request-file-diff', ['p1', REPO, { number: 7, path: 'x'.repeat(4097) }]],
    ['get-pull-request-file-diff', ['p1', REPO, { number: 7, path: 'a.txt', status: 'copied' }]],
    ['get-pull-request-file-diff', ['p1', REPO, { number: 7, path: 'a.txt', remote: '-x' }]],
    ['get-pull-request-job-log', ['p1', REPO, { jobId: '5/../../x' }]],
    ['get-pull-request-job-log', ['p1', REPO, { jobId: 1.5 }]],
    ['get-pull-request-candidates', ['p1', REPO, { kind: 'teams' }]],
    ['get-pull-request-branches', ['p1', REPO, { query: 'x'.repeat(201) }]],
    ['render-pull-request-markdown', ['p1', REPO, { text: 'x'.repeat(65537) }]],
    ['edit-pull-request', ['p1', REPO, { kind: 'delete-repository' }]],
    ['edit-pull-request', ['p1', REPO, { kind: 'title', pullRequestId: 'PR_1', title: '' }]],
    ['edit-pull-request', ['p1', REPO, { kind: 'title', pullRequestId: 'PR_1', title: 'ok', state: 'CLOSED' }]],
    ['edit-pull-request', ['p1', REPO, { kind: 'base', pullRequestId: 'PR_1', base: '--upload-pack=x' }]],
    ['edit-pull-request', ['p1', REPO, { kind: 'comment', pullRequestId: 'PR_1', body: 'x', remote: '-x' }]],
    ['edit-pull-request', ['p1', REPO, 'title']],
  ];
  for (const [method, params] of refused) {
    assert.match((await api.call(method, params)).error, /Wrong parameter|Wrong parameters/, `${method} ${JSON.stringify(params)}`);
  }
  assert.equal(calls.length, 0);
});

test("the phone's lists of actions and merge methods are the desktop's", () => {
  const pr = require(srcPaths.file('pull-requests'));
  const source = require('fs').readFileSync(srcPaths.file('remote-pull-requests.js'), 'utf8');
  const listed = (declared) => [...source.match(declared)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(listed(/action: (?:optional\()?oneOf\(([^()]*)\)/), pr.ACTIONS);
  assert.deepEqual(listed(/method: (?:optional\()?oneOf\(([^()]*)\)/), pr.MERGE_METHODS);
});
