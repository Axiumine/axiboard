// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of ipc-git-github.coverage.test.js.

const srcPaths = require('../testing/paths');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { github, githubWorld } = require('./helpers/ipc-git-github-coverage-world');

/** The Issues handlers over a fake git and gh: `asked` holds what requireGitFolder was given, `listed` the folders git was asked about. */
function issuesWorld({ attached = '/attached', remotes = [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }] } = {}) {
  const asked = [];
  const listed = [];
  const sent = [];
  require(srcPaths.file('pull-requests')).init({
    git: {
      remoteList: async (dir) => {
        listed.push(dir);
        return remotes;
      },
      configListIncludes: async () => [],
    },
    runGh: async (args, opts) => {
      const input = JSON.parse(opts.input);
      sent.push(input);
      const data = /search\(query: \$q/.test(input.query)
        ? { repository: { id: 'R_1', nameWithOwner: 'acme/widgets', hasIssuesEnabled: true }, list: { issueCount: 0, nodes: [] }, open: { issueCount: 0 }, closed: { issueCount: 0 } }
        : { repository: { id: 'R_1', hasIssuesEnabled: true, issueTemplates: [{ name: 'Bug' }], milestones: { totalCount: 0, nodes: [] }, issue: { id: 'I_3', timelineItems: {} } }, done: {} };
      return { code: 0, stderr: '', stdout: JSON.stringify({ data }) };
    },
  });
  const ipc = fakeIpc();
  github.register(ipc.ipcMain, wrappers, () => ({
    projects: {
      requireGitFolder: (id, folder) => {
        asked.push([id, folder]);
        if (!attached) throw new Error('Not a folder of this project');
        return { path: attached };
      },
    },
  }));
  return { ipc, asked, listed, sent };
}

test('get-issues lists the issues of an attached folder, with the query or the default', async () => {
  const { ipc, asked, listed, sent } = issuesWorld();
  const page = await ipc.invoke('get-issues', 1, '/f', { query: 'is:closed label:bug' });
  assert.deepEqual([page.ok, page.query, page.nameWithOwner, page.remote], [true, 'is:closed label:bug', 'acme/widgets', 'origin']);
  assert.equal(sent[0].variables.q, 'repo:acme/widgets is:issue is:closed label:bug');
  assert.equal((await ipc.invoke('get-issues', 1)).query, 'is:open');
  assert.equal((await ipc.invoke('get-issues', 2, '/g', null)).query, 'is:open');
  assert.deepEqual(asked, [
    [1, '/f'],
    [1, ''],
    [2, '/g'],
  ]);
  assert.deepEqual(listed, ['/attached', '/attached', '/attached']);
});

test('get-issue reads one issue of an attached folder', async () => {
  const { ipc, asked, listed, sent } = issuesWorld();
  const answer = await ipc.invoke('get-issue', 1, '/f', { number: 3, after: 't1' });
  assert.deepEqual([answer.ok, answer.number, answer.timeline.items], [true, 3, []]);
  assert.deepEqual([sent[0].variables.number, sent[0].variables.after, sent[0].variables.full], [3, 't1', false]);
  assert.deepEqual(await ipc.invoke('get-issue', 1), { error: 'Not an issue number', code: 'bad-request' });
  assert.deepEqual(asked, [
    [1, '/f'],
    [1, ''],
  ]);
  assert.deepEqual(listed, ['/attached']);
});

test("get-issue-candidates and get-issue-templates read what an attached folder's repository offers", async () => {
  const { ipc, asked, sent } = issuesWorld();
  assert.deepEqual(await ipc.invoke('get-issue-candidates', 1, '/f', { kind: 'milestones', query: 'v' }), { ok: true, kind: 'milestones', items: [], totalCount: 0 });
  assert.equal(sent[0].variables.query, 'v');
  assert.equal((await ipc.invoke('get-issue-candidates', 1)).code, 'bad-request');
  assert.deepEqual(await ipc.invoke('get-issue-templates', 1, '/f', { remote: 'origin' }), {
    ok: true,
    repoId: 'R_1',
    templates: [{ name: 'Bug', title: '', about: '', body: '' }],
  });
  assert.equal((await ipc.invoke('get-issue-templates', 1)).ok, true);
  assert.deepEqual(asked, [
    [1, '/f'],
    [1, ''],
    [1, '/f'],
    [1, ''],
  ]);
});

test('edit-issue changes an issue of an attached folder, and no params is a bad request', async () => {
  const { ipc, asked, sent } = issuesWorld();
  const pinned = await ipc.invoke('edit-issue', 1, '/f', { kind: 'pin', issueId: 'I_3' });
  assert.deepEqual([pinned.ok, pinned.kind, pinned.message, pinned.result.done], [true, 'pin', 'Issue pinned.', {}]);
  assert.deepEqual(sent[0].variables, { issueId: 'I_3' });
  assert.deepEqual(await ipc.invoke('edit-issue', 1), { error: 'Unknown issue change: undefined', code: 'bad-request' });
  assert.deepEqual(await ipc.invoke('edit-issue', 1, '/f', null), { error: 'Unknown issue change: undefined', code: 'bad-request' });
  assert.deepEqual(asked, [
    [1, '/f'],
    [1, ''],
    [1, '/f'],
  ]);
  assert.equal(sent.length, 1);
});

test('a folder that is not a string is the empty path, and a folder not attached stops the handler before gh', async () => {
  const world = issuesWorld();
  for (const channel of ['get-issues', 'get-issue', 'get-issue-candidates', 'get-issue-templates', 'edit-issue']) {
    await world.ipc.invoke(channel, 1, 7, {});
    await world.ipc.invoke(channel, 1, { path: '/f' }, {});
  }
  assert.deepEqual(
    world.asked.map(([, folder]) => folder),
    Array(10).fill(''),
  );
  const refused = issuesWorld({ attached: null });
  for (const channel of ['get-issues', 'get-issue', 'get-issue-candidates', 'get-issue-templates', 'edit-issue']) {
    await assert.rejects(() => refused.ipc.invoke(channel, 1, '/other', {}), /Not a folder of this project/, channel);
  }
  assert.deepEqual([refused.listed, refused.sent], [[], []]);
});

test('an attached folder with no GitHub remote answers no-github-remote', async () => {
  const { ipc } = issuesWorld({ remotes: [] });
  assert.equal((await ipc.invoke('get-issues', 1, '/f', {})).code, 'no-github-remote');
  assert.equal((await ipc.invoke('get-issue-templates', 1, '/f', {})).code, 'no-github-remote');
});

/** What `gh api -i` prints for a REST answer. */
const restAnswer = (body) => ({ code: 0, stderr: '', stdout: `HTTP/2.0 200 OK\r\n\r\n${JSON.stringify(body)}` });

test('get-actions-pending reads the waiting jobs of an attached folder; a folder that is not a string is the empty path; a folder not attached stops before gh', async () => {
  const asked = [];
  const paths = [];
  require(srcPaths.file('pull-requests')).init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args) => {
      const apiPath = args.find((a) => /^repos\//.test(a));
      paths.push(apiPath);
      if (apiPath.includes('/actions/runs?')) return restAnswer({ workflow_runs: [] });
      return restAnswer(apiPath.includes('/actions/runners') ? { total_count: 0, runners: [] } : { private: false, owner: { type: 'User' } });
    },
  });
  const ipc = fakeIpc();
  let attached = true;
  github.register(ipc.ipcMain, wrappers, () => ({
    projects: {
      requireGitFolder: (id, folder) => {
        asked.push([id, folder]);
        if (!attached) throw new Error('Not a folder of this project');
        return { path: '/attached' };
      },
    },
  }));
  const answer = await ipc.invoke('get-actions-pending', 1, '/f', { remote: 'origin' });
  assert.deepEqual([answer.ok, answer.jobs, answer.runs, answer.remote], [true, [], 0, 'origin']);
  assert.equal(paths[0], 'repos/acme/widgets');
  assert.equal((await ipc.invoke('get-actions-pending', 1)).ok, true);
  assert.equal((await ipc.invoke('get-actions-pending', 1, 7, null)).ok, true);
  assert.deepEqual(asked, [
    [1, '/f'],
    [1, ''],
    [1, ''],
  ]);
  attached = false;
  await assert.rejects(() => ipc.invoke('get-actions-pending', 1, '/other', {}), /Not a folder of this project/);
});

test('an artifact is downloaded into the folder the dialog returns, and shown there', async () => {
  const { ipc, calls, dialogs, shown } = githubWorld({ picked: { canceled: false, filePaths: ['/dl'] } });
  const answer = await ipc.invoke('save-actions-artifact', 1, '/f', { name: 'build', remote: 'origin', runId: 9 });
  assert.deepEqual(answer, { ok: true, path: '/dl/a.zip' });
  assert.deepEqual(calls, [['downloadProjectActionsArtifact', [1, '/f', { remote: 'origin', runId: 9, name: 'build', destDir: '/dl' }]]]);
  assert.equal(dialogs[0][1].id, 'sender-window');
  assert.equal(dialogs[0][2].title, 'Download build');
  assert.deepEqual(shown, ['/dl/a.zip']);
  await ipc.invoke('save-actions-artifact', 1);
  assert.deepEqual(calls.at(-1), ['downloadProjectActionsArtifact', [1, '', { remote: undefined, runId: undefined, name: undefined, destDir: '/dl' }]]);
});

test('without a window of the sender the dialog is over the main window, and the artifact has a default name', async () => {
  const { ipc, dialogs } = githubWorld({ picked: { canceled: true }, window: null });
  assert.deepEqual(await ipc.invoke('save-actions-artifact', 1, undefined), { cancelled: true });
  assert.equal(dialogs[0][1], 'main-window');
  assert.equal(dialogs[0][2].title, 'Download artifact');
});

test('an empty or cancelled folder choice downloads nothing, and a failed download is not shown', async () => {
  for (const picked of [{ canceled: false }, { canceled: false, filePaths: [] }, { canceled: true, filePaths: ['/x'] }]) {
    const { ipc, calls } = githubWorld({ picked });
    assert.deepEqual(await ipc.invoke('save-actions-artifact', 1, '/f', {}), { cancelled: true });
    assert.deepEqual(calls, []);
  }
  const failed = githubWorld({ picked: { canceled: false, filePaths: ['/dl'] }, artifact: { ok: false, path: '' } });
  assert.deepEqual(await failed.ipc.invoke('save-actions-artifact', 1, '/f', {}), { ok: false, path: '' });
  assert.deepEqual(failed.shown, []);
});

test('a job log is saved as a text file at the path the dialog returns', async () => {
  const { ipc, calls, dialogs, shown } = githubWorld({ saved: { canceled: false, filePath: '/dl/job.txt' } });
  await ipc.invoke('save-actions-log', 1, '/f', { jobId: 5, suggestedName: 'a/b:c', remote: 'origin', runId: 9, attempt: 2 });
  assert.equal(dialogs[0][2].title, 'Download log');
  assert.equal(dialogs[0][2].defaultPath, 'a-b-c.txt');
  assert.deepEqual(dialogs[0][2].filters, [{ name: 'Text', extensions: ['txt', 'log'] }]);
  assert.deepEqual(calls, [['saveProjectActionsLog', [1, '/f', { remote: 'origin', jobId: 5, runId: null, attempt: 2, filePath: '/dl/job.txt' }]]]);
  assert.deepEqual(shown, ['/dl/a.zip']);
});

test('a run log is saved as a zip, with defaults for what the page left out', async () => {
  const { ipc, calls, dialogs } = githubWorld({ saved: { canceled: false, filePath: '/dl/logs.zip' } });
  await ipc.invoke('save-actions-log', 1, undefined, { runId: 9 });
  assert.equal(dialogs[0][2].title, 'Download log archive');
  assert.equal(dialogs[0][2].defaultPath, 'logs.zip');
  assert.deepEqual(dialogs[0][2].filters, [{ name: 'Zip Archive', extensions: ['zip'] }]);
  assert.deepEqual(calls, [['saveProjectActionsLog', [1, '', { remote: undefined, jobId: null, runId: 9, attempt: null, filePath: '/dl/logs.zip' }]]]);
  await ipc.invoke('save-actions-log', 1, '/f');
  assert.equal(dialogs[1][2].defaultPath, 'logs.zip');
});

test('a job log with no suggested name is called job-log, and a cancelled save writes nothing', async () => {
  const named = githubWorld({ saved: { canceled: false, filePath: '/dl/j.txt' } });
  await named.ipc.invoke('save-actions-log', 1, '/f', { jobId: 0 });
  assert.equal(named.dialogs[0][2].defaultPath, 'job-log.txt');
  for (const saved of [{ canceled: true, filePath: '/x' }, { canceled: false }]) {
    const { ipc, calls } = githubWorld({ saved, window: null });
    assert.deepEqual(await ipc.invoke('save-actions-log', 1, '/f', {}), { cancelled: true });
    assert.deepEqual(calls, []);
  }
  const failed = githubWorld({ saved: { canceled: false, filePath: '/x' }, artifact: null });
  assert.equal(await failed.ipc.invoke('save-actions-log', 1, '/f', {}), null);
  assert.deepEqual(failed.shown, []);
});
