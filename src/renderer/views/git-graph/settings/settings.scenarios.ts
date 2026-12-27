// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph settings goldens start from (settings.golden.test.tsx): the config, the preferences, the state and
// the drawer of the page, and how a value or an element is written down.
import { byId, first } from '../../../../../testing/must';
import { golden, isMap, isSet } from '../../../../../testing/git-graph/kit';

type Json = Record<string, unknown>;

/** A value as data: functions as '[fn]', sets and maps as lists. */
export const plain = (value: unknown): unknown =>
  JSON.parse(
    JSON.stringify(value === undefined ? null : value, (_key, v: unknown) => {
      if (typeof v === 'function') return '[fn]';
      if (isSet(v)) return { set: [...v] };
      if (isMap(v)) return { map: [...v] };
      return v;
    }),
  );
export const flush = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
export const norm = (node: Node | null) => (node ? golden.normalizeHtml(node, { inner: true }) : null);
export const normHtml = (html: string) => (html ? golden.normalizeHtml(html) : '');

// --- Fixtures ---

export const CONFIG = {
  customDisplayName: 'Shop <app>',
  perRemoteVisibility: { fork: false },
  issueLinking: { regex: 'PROJ-(\\d+)', url: 'https://issues.example.com/$1' },
  pullRequestProvider: { kind: 'github', name: 'GitHub' },
  showRemoteBranches: true,
  showStashes: false,
  commitsOrder: 'topo',
  onLoadShowSpecificBranches: ['dev', 'release'],
  fetchAvatars: true,
  trustedExternalConfig: true,
  includeCommitsMentionedByReflogs: true,
  onlyFollowFirstParent: true,
  muteMergeCommits: false,
};
export const PREFS = {
  dateFormat: 'iso',
  dateType: 'commit',
  graphStyle: 'angular',
  graphUncommittedChangesStyle: 'openAtCheckedOutCommit',
  graphColours: ['#111111', '#222222'],
  columnVisibility: { date: false, author: true, commit: true },
  referenceLabelAlignment: 'branch-leading',
  combineLocalAndRemoteBranchLabels: false,
  markdownRendering: false,
  commitDetailsView: { location: 'docked', autoCenter: false },
  fileViewType: 'list',
  compactFolders: false,
  initialLoad: 500,
  loadMore: 25,
  loadMoreAutomatically: false,
  fetchAvatars: true,
  repositoryDropdownOrder: 'name',
  dialogDefaults: { merge: { squash: true } },
  contextMenuActionsVisibility: { commit: { checkout: false } },
  customBranchGlobPatterns: [{ name: 'Mine', glob: 'me/*' }],
  customPullRequestProviders: [{ name: 'Corp' }],
  customEmojiShortcodeMappings: [{ shortcode: 'x', emoji: '<' }],
};
export const REMOTES = [{ name: 'origin', url: 'https://github.com/acme/shop.git' }, { name: 'fork', url: 'git@gitlab.com:me/shop.git <x>' }, { name: 'bare' }];
export const REPOS = [{ path: '/work/shop' }, { path: '/work/api' }];

export function makeState(over: Json = {}): Json {
  return {
    repositories: REPOS.map((r) => ({ ...r })),
    selectedRepo: '/work/shop',
    repoConfig: JSON.parse(JSON.stringify(CONFIG)),
    remotes: JSON.parse(JSON.stringify(REMOTES)),
    globalPrefs: JSON.parse(JSON.stringify(PREFS)),
    headBranchName: 'main',
    rawCommits: Array.from({ length: 45 }, (_, i) => ({ subject: `c${i}` })),
    settingsTab: 'repository',
    avatarCache: new Map([['a@x', 'u']]),
    branchSelection: 'all',
    showRemoteBranches: false,
    order: 'date',
    columns: { date: true },
    ...over,
  };
}
export const withDrawer = (offsets?: { top: number; height: number }) => {
  document.body.innerHTML = '<div id="body"><div class="gg-toolbar"></div><div id="gg-settings-drawer"></div></div>';
  const body = byId('body');
  if (offsets) {
    const toolbar = first(body, '.gg-toolbar');
    Object.defineProperty(toolbar, 'offsetTop', { value: offsets.top });
    Object.defineProperty(toolbar, 'offsetHeight', { value: offsets.height });
  }
  return body;
};
