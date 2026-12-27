// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a repository's Git Graph settings and the user's preferences are until they are changed.

import type { GraphGlobalPrefs, GraphRepoConfig } from './git-graph-types';

// Axiboard's own palette for lanes 1-4, extended
// with additional hues for lanes 5-12 rather than upstream's own values.
const DEFAULT_GRAPH_COLOURS: string[] = [
  '#69c47c', '#df7180', '#e0aa63', '#8992dc',
  '#5fb3d9', '#c77dd1', '#9fd15a', '#e08fb0',
  '#6fa8e0', '#d1a5e0', '#7fd1b8', '#e0c05f',
];

export const DEFAULT_REPO_CONFIG = Object.freeze<GraphRepoConfig>({
  showRemoteBranches: true,
  showRemoteHeads: true,
  showStashes: true,
  showTags: true,
  showCommitsOnlyReferencedByTags: true,
  showUncommittedChanges: true,
  showUntrackedFiles: true,
  includeCommitsMentionedByReflogs: false,
  onlyFollowFirstParent: false,
  muteMergeCommits: true,
  muteNonAncestors: false,
  commitsOrder: 'date',
  useMailmap: false,
  signCommits: false,
  signTags: false,
  onLoadScrollToHead: false,
  onLoadShowCheckedOutBranch: false,
  onLoadShowSpecificBranches: [],
  customDisplayName: null,
  perRemoteVisibility: {},
  issueLinking: null,
  pullRequestProvider: null,
  branchDropdownSelection: 'all',
  columnWidths: {},
  commitDetailsPanelHeight: null,
  fetchAvatars: null,
  fetchAndPrune: false,
  fetchAndPruneTags: false,
  showSignatureStatus: false,
  fileEncoding: 'utf8',
  rootCommitHashes: [],
  trustedExternalConfig: false,
  trustedExternalConfigHash: null,
  codeReview: {},
  // A self-hosted GitLab host the user has
  // explicitly confirmed for this repo. Never auto-derived from the remote
  // origin URL — see git-graph-avatars.js.
  avatarsSelfHostedGitLabHost: null,
});

export const DEFAULT_GLOBAL_PREFS = Object.freeze<GraphGlobalPrefs>({
  dateFormat: 'date-time',
  dateType: 'author',
  graphStyle: 'rounded',
  graphColours: DEFAULT_GRAPH_COLOURS,
  columnVisibility: { date: true, author: true, commit: true },
  referenceLabelAlignment: 'normal',
  combineLocalAndRemoteBranchLabels: true,
  fetchAvatars: false,
  contextMenuActionsVisibility: {},
  repositoryDropdownOrder: 'attachmentOrder',
  markdownRendering: true,
  enhancedAccessibility: false,
  graphUncommittedChangesStyle: 'openAtUncommitted',
  commitDetailsView: { location: 'inline', autoCenter: true },
  fileViewType: 'tree',
  compactFolders: true,
  dialogDefaults: {
    addTag: { type: 'lightweight', pushToRemote: false },
    createBranch: { checkOut: false },
    cherryPick: { noCommit: false, recordOrigin: false },
    merge: { noFastForward: true, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
    pullBranch: { noFastForward: false, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
    rebase: { ignoreDate: true },
    resetCurrentBranchToCommit: { mode: 'mixed' },
    resetUncommittedChanges: { mode: 'mixed' },
    stashUncommittedChanges: { includeUntracked: true },
    applyStash: { reinstateIndex: false },
    popStash: { reinstateIndex: false },
    deleteBranch: { forceDelete: false },
    fetchRemote: { prune: false, pruneTags: false },
    fetchIntoLocalBranch: { forceFetch: false },
    cleanUntracked: { removeDirectories: false },
    pushBranch: { setUpstream: true, force: 'none' },
    referenceInputSpaceSubstitution: 'none',
  },
  customBranchGlobPatterns: [],
  customPullRequestProviders: [],
  customEmojiShortcodeMappings: {},
  initialLoad: 300,
  loadMore: 100,
  loadMoreAutomatically: true,
});
