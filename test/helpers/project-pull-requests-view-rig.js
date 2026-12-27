// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Pull Requests tab loaded in a vm, for test/project-pull-requests-view*.test.js.
const { installGitWorkspace } = require('../../testing/git-workspace-vm');
const vm = require('node:vm');

const { loadPullRequests } = require('../../testing/pull-requests-vm');

function loadContext(api = {}, extra = {}) {
  const icon = (name) => () => `<svg data-icon="${name}"></svg>`;
  const stored = new Map();
  const context = vm.createContext({
    window: { api },
    escapeHtml: (str) => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    pathBasename: (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || '',
    PICONS: new Proxy({}, { get: (_t, name) => icon(name) }),
    localStorage: { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, String(v)) },
    ...extra,
  });
  // The files' tree is the Changes tab's (buildGitChangeTree, gitTreeRows): the TypeScript module's.
  installGitWorkspace(context);
  return loadPullRequests(context);
}

// Values built in the vm are objects of its realm; a JSON round-trip makes
// them comparable with deepEqual here.
const plain = (value) => JSON.parse(JSON.stringify(value));

const HEAD = 'c'.repeat(40);

function pr(number, extra = {}) {
  return {
    number,
    title: `Change ${number}`,
    url: '',
    state: 'OPEN',
    isDraft: false,
    createdAt: `2026-03-${String(number).padStart(2, '0')}T09:00:00Z`,
    closedAt: null,
    mergedAt: null,
    author: 'dev-one',
    head: `feature-${number}`,
    headOid: HEAD,
    base: 'main',
    crossRepository: false,
    additions: 4,
    deletions: 2,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    reviewDecision: null,
    checks: null,
    viewerDidAuthor: false,
    ...extra,
  };
}

const REPO = { nameWithOwner: 'acme/widgets', url: '', permission: 'WRITE', canWrite: true, mergeMethods: ['merge', 'squash'], defaultMethod: 'squash', deleteBranchOnMerge: true };

// --- Files and diffs ---

const FILES = {
  truncated: false,
  files: [
    { path: 'src/app.js', oldPath: null, status: 'modified', insertions: 2, deletions: 1, patch: '@@ -1 +1,2 @@\n-a\n+b' },
    { path: 'src/new.js', oldPath: 'src/old.js', status: 'renamed', insertions: 0, deletions: 0, patch: null },
    { path: 'logo.png', oldPath: null, status: 'added', insertions: 0, deletions: 0, patch: null },
    { path: 'big.json', oldPath: null, status: 'modified', insertions: 9, deletions: 9, patch: null, tooLarge: true },
  ],
};

module.exports = { loadContext, plain, HEAD, pr, REPO, FILES };
