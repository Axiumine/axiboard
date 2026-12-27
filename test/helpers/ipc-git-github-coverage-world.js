// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What ipc-git-github.coverage.test.js and ipc-git-github-issues.coverage.test.js share.

const srcPaths = require('../../testing/paths');
const { fakeIpc, wrappers, recorder } = require('../../testing/fake-ipc');
const github = require(srcPaths.file('ipc/github'));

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
      downloadProjectActionsArtifact: async (...args) => {
        calls.push(['downloadProjectActionsArtifact', args]);
        return artifact;
      },
      saveProjectActionsLog: async (...args) => {
        calls.push(['saveProjectActionsLog', args]);
        return artifact;
      },
    },
    dialog: {
      showOpenDialog: async (...args) => {
        dialogs.push(['open', ...args]);
        return picked;
      },
      showSaveDialog: async (...args) => {
        dialogs.push(['save', ...args]);
        return saved;
      },
    },
    BrowserWindow: { fromWebContents: () => window },
    mainWindow: 'main-window',
    shell: { showItemInFolder: (file) => shown.push(file) },
  }));
  return { ipc, calls, dialogs, shown };
}

module.exports = { github, GITHUB_METHODS, githubWorld };
