// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the Git Graph the screens offer, as the desktop's drawer has them: each key, its label, and what it
// is when nothing is saved.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

/** A switch: its key, its label, and whether it is on when the setting says nothing. */
type Switch = [string, string, boolean];
/** A choice: its key, its label, and the values with their names, the first the one in use when nothing is saved. */
type Options = [string, string][];

const DISPLAY_SWITCHES: Switch[] = [
  ['showRemoteBranches', 'Show Remote Branches', true],
  ['showRemoteHeads', 'Show Remote HEAD refs', true],
  ['showStashes', 'Show Stashes', true],
  ['showTags', 'Show Tags', true],
  ['showCommitsOnlyReferencedByTags', 'Show commits only reachable via tags', true],
  ['showUncommittedChanges', 'Show Uncommitted Changes', true],
  ['showUntrackedFiles', 'Show Untracked Files', true],
  ['includeCommitsMentionedByReflogs', 'Include commits only mentioned by reflogs', false],
  ['onlyFollowFirstParent', 'Only follow first parent', false],
  ['muteNonAncestors', 'Mute commits not ancestors of HEAD', false],
  ['muteMergeCommits', 'Mute merge commits', true],
  ['useMailmap', 'Use .mailmap', false],
  ['signCommits', 'Sign new commits', false],
  ['signTags', 'Sign new tags', false],
  ['showSignatureStatus', 'Show signature status in Commit Details', false],
];
const OPEN_SWITCHES: Switch[] = [
  ['onLoadScrollToHead', 'Scroll to HEAD', false],
  ['onLoadShowCheckedOutBranch', 'Show only the checked-out branch', false],
];
const FETCH_SWITCHES: Switch[] = [
  ['fetchAndPrune', 'Prune when fetching from Remote(s)', false],
  ['fetchAndPruneTags', 'Also prune tags', false],
];
const COMMIT_ORDERS: Options = [
  ['date', 'Date'],
  ['author-date', 'Author Date'],
  ['topo', 'Topological'],
];

const GLOBAL_CHOICES: [string, string, Options][] = [
  [
    'dateFormat',
    'Date format',
    [
      ['date-time', 'Date & Time'],
      ['date-only', 'Date Only'],
      ['iso', 'ISO Date & Time'],
      ['iso-date-only', 'ISO Date Only'],
      ['relative', 'Relative'],
    ],
  ],
  [
    'dateType',
    'Date type',
    [
      ['author', 'Author Date'],
      ['commit', 'Commit Date'],
    ],
  ],
  [
    'graphStyle',
    'Graph style',
    [
      ['rounded', 'Rounded'],
      ['angular', 'Angular'],
    ],
  ],
  [
    'graphUncommittedChangesStyle',
    'Uncommitted changes marker',
    [
      ['openAtUncommitted', 'At the Uncommitted Changes'],
      ['openAtCheckedOutCommit', 'At the Checked Out Commit'],
    ],
  ],
  [
    'referenceLabelAlignment',
    'Reference labels',
    [
      ['normal', 'Normal'],
      ['branches-left-tags-right', 'Branches left, tags right'],
      ['branches-on-graph-tags-right', 'Branches on the graph, tags right'],
    ],
  ],
  [
    'fileViewType',
    'File list layout',
    [
      ['tree', 'File Tree'],
      ['list', 'File List'],
    ],
  ],
  [
    'repositoryDropdownOrder',
    'Repository order',
    [
      ['attachmentOrder', 'Order Attached'],
      ['name', 'Name'],
      ['fullPath', 'Full Path'],
    ],
  ],
];
const GLOBAL_SWITCHES: Switch[] = [
  ['combineLocalAndRemoteBranchLabels', 'Combine local and remote branch labels', true],
  ['markdownRendering', 'Render Markdown in commit messages', true],
  ['compactFolders', 'Compact single-child folders', true],
  ['loadMoreAutomatically', 'Load more automatically on scroll', true],
  ['fetchAvatars', 'Fetch avatars by default', false],
];
/** A number: its key, its label and what it is when the setting says nothing. */
const GLOBAL_COUNTS: [string, string, number][] = [
  ['initialLoad', 'Initial commits loaded', 300],
  ['loadMore', '"Load More" batch size', 100],
];

export type { Switch, Options };

export { DISPLAY_SWITCHES, OPEN_SWITCHES, FETCH_SWITCHES, COMMIT_ORDERS, GLOBAL_CHOICES, GLOBAL_SWITCHES, GLOBAL_COUNTS };
