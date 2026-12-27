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
const { GITHUB_METHODS, githubWorld, github } = require('./helpers/ipc-git-github-coverage-world');
const git = require(srcPaths.file('ipc/git'));

const GIT_METHODS = [
  'folderGitStatus',
  'projectGitInfo',
  'initProjectGit',
  'projectGitDiff',
  'stageProjectGitFiles',
  'projectGitCommitMessage',
  'stageProjectGitLines',
  'discardProjectGitFiles',
  'ignoreProjectGitPaths',
  'readProjectGitEditFile',
  'saveProjectGitEditFile',
  'folderGitInfo',
  'projectGitGraph',
  'projectGitGraphCommitDetail',
  'projectGitGraphCompareDetail',
  'projectGitGraphFileAtRevision',
  'projectGitGraphFileDiffBetween',
  'projectGitGraphRepoConfig',
  'setProjectGitGraphRepoConfig',
  'trustProjectGitGraphRepoConfig',
  'setProjectGitGraphAvatarsSelfHostedGitLabHost',
  'exportProjectGitGraphRepoConfig',
  'projectGitGraphUserDetails',
  'projectGitGraphRemotes',
  'projectGitGraphTagDetails',
  'projectGitGraphAvatarUrl',
  'runProjectGitGraphAction',
  'cancelProjectGitGraphAction',
];

function gitWorld({ choice = { response: 1 }, saved = { canceled: false, filePath: '/out/x.zip' } } = {}) {
  const calls = [];
  const ipc = fakeIpc();
  const dialogs = [];
  const projects = recorder(GIT_METHODS, calls);
  const trashed = [];
  const original = projects.discardProjectGitFiles;
  projects.discardProjectGitFiles = (id, folder, paths, options) => {
    options.trash('/gone');
    return original(id, folder, paths);
  };
  git.register(ipc.ipcMain, wrappers, () => ({
    projects,
    repoWebUrl: recorder(['folderWebUrl'], calls),
    repoScan: recorder(['findRepositories'], calls),
    gitGraphService: recorder(['getGitGraphGlobalPreferences', 'setGitGraphGlobalPreferences'], calls),
    gitGraphAvatars: recorder(['clearCache'], calls),
    shell: {
      trashItem: (file) => {
        trashed.push(file);
        return Promise.resolve();
      },
    },
    dialog: {
      showMessageBox: async (...args) => {
        dialogs.push(['box', ...args]);
        return choice;
      },
      showSaveDialog: async (...args) => {
        dialogs.push(['save', ...args]);
        return saved;
      },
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
  assert.deepEqual(calls, [
    ['discardProjectGitFiles', [1, '/f', ['a']]],
    ['discardProjectGitFiles', [1, '', null]],
  ]);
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

for (const [channel, method] of Object.entries(GITHUB_METHODS)) {
  test(`${channel} calls projects.${method} with the folder as a string and the options or {}`, async () => {
    const { ipc, calls } = githubWorld();
    assert.deepEqual(await ipc.invoke(channel, 1, '/f', { a: 1 }), { from: method });
    assert.deepEqual(await ipc.invoke(channel, 1), { from: method });
    assert.deepEqual(calls, [
      [method, [1, '/f', { a: 1 }]],
      [method, [1, '', {}]],
    ]);
  });
}

test("get-project-forges tells the services of the project's repositories, and asks glab again only when told to", async () => {
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-ipc-forges-'));
  let asked = 0;
  glab.init({
    runGlab: async () => {
      asked++;
      return { code: 0, stderr: '', stdout: JSON.stringify({ hosts: [{ host: 'git.example.com', token_source: 'keyring' }] }) };
    },
  });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
  const run = (...args) => execFileSync('git', args);
  try {
    run('init', '-q', root);
    run('-C', root, 'remote', 'add', 'origin', 'git@git.example.com:team/app.git');
    const ipc = fakeIpc();
    const listed = [];
    github.register(ipc.ipcMain, wrappers, () => ({
      projects: {
        projectGitFolders: (id) => {
          listed.push(id);
          return [{ path: root, mode: 'in-place' }];
        },
      },
    }));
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
