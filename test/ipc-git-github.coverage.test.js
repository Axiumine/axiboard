// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ipc/git.ts and ipc/github.ts: what each handler asks its dependencies and what it answers.
const srcPaths = require('../testing/paths');
const { fakeIpc, wrappers, recorder } = require('../testing/fake-ipc');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const git = require(srcPaths.file('ipc/git'));
const github = require(srcPaths.file('ipc/github'));

const GIT_METHODS = [
  'folderGitStatus', 'projectGitInfo', 'initProjectGit', 'projectGitDiff', 'stageProjectGitFiles', 'projectGitCommitMessage',
  'stageProjectGitLines', 'discardProjectGitFiles', 'ignoreProjectGitPaths', 'readProjectGitEditFile', 'saveProjectGitEditFile',
  'folderGitInfo', 'projectGitGraph', 'projectGitGraphCommitDetail', 'projectGitGraphCompareDetail', 'projectGitGraphFileAtRevision',
  'projectGitGraphFileDiffBetween', 'projectGitGraphRepoConfig', 'setProjectGitGraphRepoConfig', 'trustProjectGitGraphRepoConfig',
  'setProjectGitGraphAvatarsSelfHostedGitLabHost', 'exportProjectGitGraphRepoConfig', 'projectGitGraphUserDetails', 'projectGitGraphRemotes',
  'projectGitGraphTagDetails', 'projectGitGraphAvatarUrl', 'runProjectGitGraphAction', 'cancelProjectGitGraphAction',
];

function gitWorld({ choice = { response: 1 }, saved = { canceled: false, filePath: '/out/x.zip' } } = {}) {
  const calls = [];
  const ipc = fakeIpc();
  const dialogs = [];
  const projects = recorder(GIT_METHODS, calls);
  const trashed = [];
  const original = projects.discardProjectGitFiles;
  projects.discardProjectGitFiles = (id, folder, paths, options) => { options.trash('/gone'); return original(id, folder, paths); };
  git.register(ipc.ipcMain, wrappers, () => ({
    projects,
    repoWebUrl: recorder(['folderWebUrl'], calls),
    repoScan: recorder(['findRepositories'], calls),
    gitGraphService: recorder(['getGitGraphGlobalPreferences', 'setGitGraphGlobalPreferences'], calls),
    gitGraphAvatars: recorder(['clearCache'], calls),
    shell: { trashItem: file => { trashed.push(file); return Promise.resolve(); } },
    dialog: {
      showMessageBox: async (...args) => { dialogs.push(['box', ...args]); return choice; },
      showSaveDialog: async (...args) => { dialogs.push(['save', ...args]); return saved; },
    },
    mainWindow: 'main-window',
    path,
  }));
  return { ipc, calls, dialogs, trashed };
}

// [channel, arguments given, method called, arguments it gets]
const GIT_CASES = [
  ['get-project-git-status', [1, { a: 1 }], 'folderGitStatus', [1, { a: 1 }]],
  ['get-project-git-status', [1], 'folderGitStatus', [1, {}]],
  ['get-project-git-info', [1], 'projectGitInfo', [1, { patient: true }]],
  ['init-project-folder-git', [1], 'initProjectGit', [1]],
  ['get-project-git-diff', [1, '/f', 'a.txt', 'staged'], 'projectGitDiff', [1, '/f', 'a.txt', 'staged']],
  ['stage-project-git-files', [1, '/f', ['a'], 1], 'stageProjectGitFiles', [1, '/f', ['a'], true]],
  ['stage-project-git-files', [1], 'stageProjectGitFiles', [1, '', null, false]],
  ['get-project-git-commit-message', [1, '/f'], 'projectGitCommitMessage', [1, '/f']],
  ['get-project-git-commit-message', [1], 'projectGitCommitMessage', [1, '']],
  ['stage-project-git-lines', [1, '/f', 'a', 'unstaged', 'd1', [1, 2]], 'stageProjectGitLines', [1, '/f', { filePath: 'a', side: 'unstaged', diffId: 'd1', lines: [1, 2] }]],
  ['stage-project-git-lines', [1, undefined, 'a', 'unstaged', undefined, 'no'], 'stageProjectGitLines', [1, '', { filePath: 'a', side: 'unstaged', diffId: '', lines: [] }]],
  ['ignore-project-git-paths', [1, '/f', ['a'], 1], 'ignoreProjectGitPaths', [1, '/f', ['a'], { untrack: true, folders: undefined }]],
  ['ignore-project-git-paths', [1, undefined, 'a', 0, ['b/']], 'ignoreProjectGitPaths', [1, '', [], { untrack: false, folders: ['b/'] }]],
  ['read-project-git-edit-file', [1, '/f', 'a'], 'readProjectGitEditFile', [1, '/f', 'a']],
  ['read-project-git-edit-file', [1], 'readProjectGitEditFile', [1, '', '']],
  ['save-project-git-edit-file', [1, '/f', 'a', 'text', 'v1'], 'saveProjectGitEditFile', [1, '/f', { filePath: 'a', content: 'text', version: 'v1' }]],
  ['save-project-git-edit-file', [1, undefined, undefined, 'text', 'v1'], 'saveProjectGitEditFile', [1, '', { filePath: '', content: 'text', version: 'v1' }]],
  ['get-folder-git-status', ['/f'], 'folderGitInfo', ['/f']],
  ['get-folder-git-status', [], 'folderGitInfo', ['']],
  ['get-folder-repo-url', ['/f'], 'folderWebUrl', ['/f']],
  ['get-folder-repo-url', [], 'folderWebUrl', ['']],
  ['find-folder-repositories', ['/f'], 'findRepositories', ['/f']],
  ['find-folder-repositories', [], 'findRepositories', ['']],
  ['get-project-git-graph', [1, '/f', { a: 1 }], 'projectGitGraph', [1, '/f', { a: 1 }]],
  ['get-project-git-graph', [1], 'projectGitGraph', [1, '', {}]],
  ['get-git-graph-commit-detail', [1, '/f', 'h'], 'projectGitGraphCommitDetail', [1, '/f', 'h']],
  ['get-git-graph-commit-detail', [1, undefined, 'h'], 'projectGitGraphCommitDetail', [1, '', 'h']],
  ['get-git-graph-compare-detail', [1, '/f', 'a', 'b'], 'projectGitGraphCompareDetail', [1, '/f', 'a', 'b']],
  ['get-git-graph-compare-detail', [1, undefined, 'a', 'b'], 'projectGitGraphCompareDetail', [1, '', 'a', 'b']],
  ['get-git-graph-file-at-revision', [1, '/f', 'r', 'a'], 'projectGitGraphFileAtRevision', [1, '/f', 'r', 'a']],
  ['get-git-graph-file-at-revision', [1, undefined, 'r', 'a'], 'projectGitGraphFileAtRevision', [1, '', 'r', 'a']],
  ['get-git-graph-file-diff-between', [1, '/f', 'a', null, 'p'], 'projectGitGraphFileDiffBetween', [1, '/f', { fromRev: 'a', toRevOrNull: null, filePath: 'p' }]],
  ['get-git-graph-file-diff-between', [1, undefined, 'a', 'b', 'p'], 'projectGitGraphFileDiffBetween', [1, '', { fromRev: 'a', toRevOrNull: 'b', filePath: 'p' }]],
  ['get-git-graph-repo-config', [1, '/f'], 'projectGitGraphRepoConfig', [1, '/f']],
  ['get-git-graph-repo-config', [1], 'projectGitGraphRepoConfig', [1, '']],
  ['set-git-graph-repo-config', [1, '/f', { a: 1 }], 'setProjectGitGraphRepoConfig', [1, '/f', { a: 1 }]],
  ['set-git-graph-repo-config', [1], 'setProjectGitGraphRepoConfig', [1, '', {}]],
  ['trust-git-graph-repo-config', [1, '/f', 1], 'trustProjectGitGraphRepoConfig', [1, '/f', true]],
  ['trust-git-graph-repo-config', [1], 'trustProjectGitGraphRepoConfig', [1, '', false]],
  ['export-git-graph-repo-config', [1, '/f'], 'exportProjectGitGraphRepoConfig', [1, '/f']],
  ['export-git-graph-repo-config', [1], 'exportProjectGitGraphRepoConfig', [1, '']],
  ['get-git-graph-user-details', [1, '/f'], 'projectGitGraphUserDetails', [1, '/f']],
  ['get-git-graph-user-details', [1], 'projectGitGraphUserDetails', [1, '']],
  ['get-git-graph-global-preferences', [], 'getGitGraphGlobalPreferences', []],
  ['set-git-graph-global-preferences', [{ a: 1 }], 'setGitGraphGlobalPreferences', [{ a: 1 }]],
  ['set-git-graph-global-preferences', [], 'setGitGraphGlobalPreferences', [{}]],
  ['get-git-graph-remotes', [1, '/f'], 'projectGitGraphRemotes', [1, '/f']],
  ['get-git-graph-remotes', [1], 'projectGitGraphRemotes', [1, '']],
  ['get-git-graph-tag-details', [1, '/f', 'v1'], 'projectGitGraphTagDetails', [1, '/f', 'v1']],
  ['get-git-graph-tag-details', [1, undefined, 'v1'], 'projectGitGraphTagDetails', [1, '', 'v1']],
  ['get-git-graph-avatar-url', [1, '/f', 'a@b'], 'projectGitGraphAvatarUrl', [1, '/f', 'a@b']],
  ['get-git-graph-avatar-url', [1, undefined, 'a@b'], 'projectGitGraphAvatarUrl', [1, '', 'a@b']],
  ['clear-git-graph-avatar-cache', [], 'clearCache', []],
  ['run-git-graph-action', [1, '/f', 'fetch', { a: 1 }], 'runProjectGitGraphAction', [1, '/f', 'fetch', { a: 1 }]],
  ['run-git-graph-action', [1], 'runProjectGitGraphAction', [1, '', '', {}]],
  ['cancel-git-graph-action', [1, '/f', 'fetch'], 'cancelProjectGitGraphAction', [1, '/f', 'fetch']],
  ['cancel-git-graph-action', [1], 'cancelProjectGitGraphAction', [1, '', '']],
];

for (const [channel, args, method, expected] of GIT_CASES) {
  test(`${channel}(${JSON.stringify(args)}) calls ${method}`, async () => {
    const { ipc, calls } = gitWorld();
    assert.deepEqual(await ipc.invoke(channel, ...args), { from: method });
    assert.deepEqual(calls, [[method, expected]]);
  });
}

test('a phone, whose call has no event, is not made to wait for a slow repository', async () => {
  const { ipc, calls } = gitWorld();
  await ipc.handlers.get('get-project-git-info')(null, 1);
  assert.deepEqual(calls, [['projectGitInfo', [1, { patient: false }]]]);
});

test('discarding untracked files hands the project a trash that moves them to the system Trash', async () => {
  const { ipc, calls, trashed } = gitWorld();
  await ipc.invoke('discard-project-git-files', 1, '/f', ['a']);
  await ipc.invoke('discard-project-git-files', 1);
  assert.deepEqual(calls, [['discardProjectGitFiles', [1, '/f', ['a']]], ['discardProjectGitFiles', [1, '', null]]]);
  assert.deepEqual(trashed, ['/gone', '/gone']);
});

test('the GitLab host is confirmed in a dialog of this process before it is written', async () => {
  const { ipc, calls, dialogs } = gitWorld();
  assert.deepEqual(await ipc.invoke('confirm-git-graph-avatars-gitlab-host', 1, '/f', 'git.example.org'), { from: 'setProjectGitGraphAvatarsSelfHostedGitLabHost' });
  assert.deepEqual(calls, [['setProjectGitGraphAvatarsSelfHostedGitLabHost', [1, '/f', 'git.example.org']]]);
  assert.equal(dialogs[0][1], 'main-window');
  assert.match(dialogs[0][2].message, /"git\.example\.org"/);
});

test('a GitLab host the user does not confirm is not written', async () => {
  const { ipc, calls } = gitWorld({ choice: { response: 0 } });
  assert.deepEqual(await ipc.invoke('confirm-git-graph-avatars-gitlab-host', 1, '/f', 'git.example.org'), { cancelled: true });
  assert.deepEqual(calls, []);
});

test('clearing the GitLab host, or giving none, needs no question', async () => {
  const { ipc, calls, dialogs } = gitWorld();
  await ipc.invoke('confirm-git-graph-avatars-gitlab-host', 1, '/f', null);
  await ipc.invoke('confirm-git-graph-avatars-gitlab-host', 1, undefined, '   ');
  await ipc.invoke('confirm-git-graph-avatars-gitlab-host', 1, '/f', 5);
  assert.deepEqual(dialogs, []);
  assert.deepEqual(calls, [
    ['setProjectGitGraphAvatarsSelfHostedGitLabHost', [1, '/f', null]],
    ['setProjectGitGraphAvatarsSelfHostedGitLabHost', [1, '', '   ']],
    ['setProjectGitGraphAvatarsSelfHostedGitLabHost', [1, '/f', 5]],
  ]);
});

test('Create Archive takes its destination from the save dialog, and the format from its extension', async () => {
  const zip = gitWorld();
  await zip.ipc.invoke('save-git-graph-archive', 1, '/f', { suggestedName: 'a/b\\c', ref: 'main', refType: 'branch', remote: 'origin' });
  assert.equal(zip.dialogs[0][2].defaultPath, 'a-b-c.zip');
  assert.deepEqual(zip.calls, [['runProjectGitGraphAction', [1, '/f', 'createArchive', { ref: 'main', refType: 'branch', remote: 'origin', format: 'zip', absPath: '/out/x.zip' }]]]);
  const tar = gitWorld({ saved: { canceled: false, filePath: '/out/x.TAR' } });
  await tar.ipc.invoke('save-git-graph-archive', 1, undefined);
  assert.equal(tar.dialogs[0][2].defaultPath, 'archive.zip');
  assert.equal(tar.calls[0][1][2], 'createArchive');
  assert.equal(tar.calls[0][1][3].format, 'tar');
  assert.equal(tar.calls[0][1][1], '');
});

test('a cancelled save dialog creates no archive', async () => {
  for (const saved of [{ canceled: true, filePath: '/x' }, { canceled: false }]) {
    const { ipc, calls } = gitWorld({ saved });
    assert.deepEqual(await ipc.invoke('save-git-graph-archive', 1, '/f', {}), { cancelled: true });
    assert.deepEqual(calls, []);
  }
});

const GITHUB_METHODS = {
  'get-pull-requests': 'projectPullRequests',
  'get-pull-requests-page': 'projectPullRequestsPage',
  'get-pull-request-files': 'projectPullRequestFiles',
  'get-pull-request-file-diff': 'projectPullRequestFileDiff',
  'run-pull-request-action': 'runProjectPullRequestAction',
  'get-pull-request-conversation': 'projectPullRequestConversation',
  'get-pull-request-commits': 'projectPullRequestCommits',
  'get-pull-request-commit-files': 'projectPullRequestCommitFiles',
  'get-pull-request-checks': 'projectPullRequestChecks',
  'get-pull-request-job-log': 'projectPullRequestJobLog',
  'get-pull-request-viewed': 'projectPullRequestViewed',
  'get-pull-request-branches': 'projectPullRequestBranches',
  'get-pull-request-candidates': 'projectPullRequestCandidates',
  'render-pull-request-markdown': 'renderProjectPullRequestMarkdown',
  'get-pull-request-texts': 'projectPullRequestTexts',
  'edit-pull-request': 'editProjectPullRequest',
  'get-actions-workflows': 'projectActionsWorkflows',
  'get-actions-runs': 'projectActionsRuns',
  'get-actions-run': 'projectActionsRun',
  'get-actions-job': 'projectActionsJob',
  'get-actions-step-log': 'projectActionsStepLog',
  'get-actions-job-log': 'projectActionsJobLog',
  'get-actions-workflow-file': 'projectActionsWorkflowFile',
  'get-actions-dispatch-form': 'projectActionsDispatchForm',
  'get-actions-refs': 'projectActionsRefs',
  'get-actions-caches': 'projectActionsCaches',
  'get-actions-runners': 'projectActionsRunners',
  'get-actions-deployments': 'projectActionsDeployments',
  'edit-actions': 'editProjectActions',
};

function githubWorld({ picked, saved, artifact = { ok: true, path: '/dl/a.zip' }, window = { id: 'sender-window' } } = {}) {
  const calls = [];
  const ipc = fakeIpc();
  const dialogs = [];
  const shown = [];
  github.register(ipc.ipcMain, wrappers, () => ({
    projects: {
      ...recorder(Object.values(GITHUB_METHODS), calls),
      downloadProjectActionsArtifact: async (...args) => { calls.push(['downloadProjectActionsArtifact', args]); return artifact; },
      saveProjectActionsLog: async (...args) => { calls.push(['saveProjectActionsLog', args]); return artifact; },
    },
    dialog: {
      showOpenDialog: async (...args) => { dialogs.push(['open', ...args]); return picked; },
      showSaveDialog: async (...args) => { dialogs.push(['save', ...args]); return saved; },
    },
    BrowserWindow: { fromWebContents: () => window },
    mainWindow: 'main-window',
    shell: { showItemInFolder: file => shown.push(file) },
  }));
  return { ipc, calls, dialogs, shown };
}

for (const [channel, method] of Object.entries(GITHUB_METHODS)) {
  test(`${channel} calls projects.${method} with the folder as a string and the options or {}`, async () => {
    const { ipc, calls } = githubWorld();
    assert.deepEqual(await ipc.invoke(channel, 1, '/f', { a: 1 }), { from: method });
    assert.deepEqual(await ipc.invoke(channel, 1), { from: method });
    assert.deepEqual(calls, [[method, [1, '/f', { a: 1 }]], [method, [1, '', {}]]]);
  });
}

/** The Issues handlers over a fake git and gh: `asked` holds what requireGitFolder was given, `listed` the folders git was asked about. */
function issuesWorld({ attached = '/attached', remotes = [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }] } = {}) {
  const asked = [];
  const listed = [];
  const sent = [];
  require(srcPaths.file('pull-requests')).init({
    git: { remoteList: async dir => { listed.push(dir); return remotes; }, configListIncludes: async () => [] },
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

test('get-project-forges tells the services of the project\'s repositories, and asks glab again only when told to', async () => {
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ipc-forges-'));
  let asked = 0;
  glab.init({ runGlab: async () => { asked++; return { code: 0, stderr: '', stdout: JSON.stringify({ hosts: [{ host: 'git.example.com', token_source: 'keyring' }] }) }; } });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
  const run = (...args) => execFileSync('git', args);
  try {
    run('init', '-q', root);
    run('-C', root, 'remote', 'add', 'origin', 'git@git.example.com:team/app.git');
    const ipc = fakeIpc();
    const listed = [];
    github.register(ipc.ipcMain, wrappers, () => ({ projects: { projectGitFolders: (id) => { listed.push(id); return [{ path: root, mode: 'in-place' }]; } } }));
    const expected = { ok: true, repositories: [{ path: root, github: false, gitlab: true, otherHosts: [] }] };
    assert.deepEqual(await ipc.invoke('get-project-forges', 'p1', { fresh: true }), expected);
    for (const opts of [undefined, null, {}, { fresh: 'yes' }]) assert.deepEqual(await ipc.invoke('get-project-forges', 'p1', opts), expected);
    assert.equal(asked, 1);
    assert.deepEqual(listed, ['p1', 'p1', 'p1', 'p1', 'p1']);
  } finally {
    glab.init({});
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('get-issues lists the issues of an attached folder, with the query or the default', async () => {
  const { ipc, asked, listed, sent } = issuesWorld();
  const page = await ipc.invoke('get-issues', 1, '/f', { query: 'is:closed label:bug' });
  assert.deepEqual([page.ok, page.query, page.nameWithOwner, page.remote], [true, 'is:closed label:bug', 'acme/widgets', 'origin']);
  assert.equal(sent[0].variables.q, 'repo:acme/widgets is:issue is:closed label:bug');
  assert.equal((await ipc.invoke('get-issues', 1)).query, 'is:open');
  assert.equal((await ipc.invoke('get-issues', 2, '/g', null)).query, 'is:open');
  assert.deepEqual(asked, [[1, '/f'], [1, ''], [2, '/g']]);
  assert.deepEqual(listed, ['/attached', '/attached', '/attached']);
});

test('get-issue reads one issue of an attached folder', async () => {
  const { ipc, asked, listed, sent } = issuesWorld();
  const answer = await ipc.invoke('get-issue', 1, '/f', { number: 3, after: 't1' });
  assert.deepEqual([answer.ok, answer.number, answer.timeline.items], [true, 3, []]);
  assert.deepEqual([sent[0].variables.number, sent[0].variables.after, sent[0].variables.full], [3, 't1', false]);
  assert.deepEqual(await ipc.invoke('get-issue', 1), { error: 'Not an issue number', code: 'bad-request' });
  assert.deepEqual(asked, [[1, '/f'], [1, '']]);
  assert.deepEqual(listed, ['/attached']);
});

test('get-issue-candidates and get-issue-templates read what an attached folder\'s repository offers', async () => {
  const { ipc, asked, sent } = issuesWorld();
  assert.deepEqual(await ipc.invoke('get-issue-candidates', 1, '/f', { kind: 'milestones', query: 'v' }), { ok: true, kind: 'milestones', items: [], totalCount: 0 });
  assert.equal(sent[0].variables.query, 'v');
  assert.equal((await ipc.invoke('get-issue-candidates', 1)).code, 'bad-request');
  assert.deepEqual(await ipc.invoke('get-issue-templates', 1, '/f', { remote: 'origin' }), {
    ok: true, repoId: 'R_1', templates: [{ name: 'Bug', title: '', about: '', body: '' }],
  });
  assert.equal((await ipc.invoke('get-issue-templates', 1)).ok, true);
  assert.deepEqual(asked, [[1, '/f'], [1, ''], [1, '/f'], [1, '']]);
});

test('edit-issue changes an issue of an attached folder, and no params is a bad request', async () => {
  const { ipc, asked, sent } = issuesWorld();
  const pinned = await ipc.invoke('edit-issue', 1, '/f', { kind: 'pin', issueId: 'I_3' });
  assert.deepEqual([pinned.ok, pinned.kind, pinned.message, pinned.result.done], [true, 'pin', 'Issue pinned.', {}]);
  assert.deepEqual(sent[0].variables, { issueId: 'I_3' });
  assert.deepEqual(await ipc.invoke('edit-issue', 1), { error: 'Unknown issue change: undefined', code: 'bad-request' });
  assert.deepEqual(await ipc.invoke('edit-issue', 1, '/f', null), { error: 'Unknown issue change: undefined', code: 'bad-request' });
  assert.deepEqual(asked, [[1, '/f'], [1, ''], [1, '/f']]);
  assert.equal(sent.length, 1);
});

test('a folder that is not a string is the empty path, and a folder not attached stops the handler before gh', async () => {
  const world = issuesWorld();
  for (const channel of ['get-issues', 'get-issue', 'get-issue-candidates', 'get-issue-templates', 'edit-issue']) {
    await world.ipc.invoke(channel, 1, 7, {});
    await world.ipc.invoke(channel, 1, { path: '/f' }, {});
  }
  assert.deepEqual(world.asked.map(([, folder]) => folder), Array(10).fill(''));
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
const restAnswer = body => ({ code: 0, stderr: '', stdout: `HTTP/2.0 200 OK\r\n\r\n${JSON.stringify(body)}` });

test('get-actions-pending reads the waiting jobs of an attached folder; a folder that is not a string is the empty path; a folder not attached stops before gh', async () => {
  const asked = [];
  const paths = [];
  require(srcPaths.file('pull-requests')).init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args) => {
      const apiPath = args.find(a => /^repos\//.test(a));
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
  assert.deepEqual(asked, [[1, '/f'], [1, ''], [1, '']]);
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
