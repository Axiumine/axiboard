// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge buttons of GitHub and GitLab, from a window or a phone, ask the reviews of the project before they merge
// (projects-github.ts, ipc/gitlab-mrs.ts): a refused merge reaches neither gh nor GitLab.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const paths = require('../testing/paths');

const ran = [];
const stub = (file, exports) => {
  const at = require.resolve(paths.file(file));
  require.cache[at] = { id: at, filename: at, loaded: true, exports };
};
stub('src/main/projects-git-folders.ts', { requireGitFolder: (_id, folder) => ({ path: folder }) });
stub('src/main/pull-requests.ts', {
  runAction: async (dir, params) => {
    ran.push(['gh', dir, params]);
    return { ok: true };
  },
});
stub('src/main/gitlab/merge-request-edits.ts', {
  edit: async (folder, change) => {
    ran.push(['glab', folder, change]);
    return { ok: true };
  },
});

const { connectQuality } = require(paths.file('src/main/agents/quality/hooks.ts'));
const { runProjectPullRequestAction } = require(paths.file('src/main/projects-github.ts'));
const { registerMergeRequests } = require(paths.file('src/main/ipc/gitlab-mrs.ts'));

const SHA = 'a'.repeat(40);

function rule(reason) {
  const asked = [];
  ran.length = 0;
  connectQuality({
    landingRefusal: async (request) => {
      asked.push(request);
      return reason;
    },
  });
  return asked;
}

test('a merge on GitHub waits for the review and runs gh only once it may', async () => {
  const asked = rule('No pass yet.');
  assert.deepEqual(await runProjectPullRequestAction('p1', '/repo', { number: 7, action: 'merge', headOid: SHA }), { error: 'No pass yet.', code: 'needs-review' });
  // A merge that does not say which commit is asked about all the same.
  await runProjectPullRequestAction('p1', '/repo', { number: 7, action: 'merge' });
  assert.deepEqual(asked, [
    { projectId: 'p1', folder: '/repo', commit: SHA },
    { projectId: 'p1', folder: '/repo', commit: '' },
  ]);
  assert.deepEqual(ran, []);
  rule(null);
  await runProjectPullRequestAction('p1', '/repo', { number: 7, action: 'merge', headOid: SHA });
  assert.equal(ran.length, 1);
});

test('closing or marking ready a pull request asks no review', async () => {
  const asked = rule('No pass yet.');
  await runProjectPullRequestAction('p1', '/repo', { number: 7, action: 'close' });
  await runProjectPullRequestAction('p1', '/repo');
  assert.deepEqual(asked, []);
  assert.deepEqual(
    ran.map(([, , params]) => params.action),
    ['close', undefined],
  );
});

test('a merge request merges on GitLab only once the review lets it, other changes ask nothing', async () => {
  const { ipcMain, invoke } = fakeIpc();
  registerMergeRequests(ipcMain, wrappers, (_id, folder) => folder);
  const edit = (change) => invoke('edit-gitlab-merge-request', 'p1', '/repo', change);
  const asked = rule('No pass yet.');
  assert.deepEqual(await edit({ kind: 'merge', iid: 3, sha: SHA }), { error: 'No pass yet.' });
  assert.deepEqual(await edit({ kind: 'merge', iid: 3 }), { error: 'No pass yet.' });
  assert.deepEqual(
    asked.map((request) => [request.projectId, request.folder, request.commit]),
    [
      ['p1', '/repo', SHA],
      ['p1', '/repo', ''],
    ],
  );
  assert.deepEqual(ran, []);
  await edit({ kind: 'approve', iid: 3, sha: SHA });
  assert.equal(asked.length, 2);
  rule(null);
  await edit({ kind: 'merge', iid: 3, sha: SHA });
  assert.deepEqual(ran, [['glab', '/repo', { kind: 'merge', iid: 3, sha: SHA, remote: null }]]);
});
