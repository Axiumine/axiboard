// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// render.ts against git-graph-render.js (the legacy helpers it replaces): the
// same inputs give the same strings, layouts and objects. The legacy file is
// gone: its outputs on these inputs are the goldens in
// testing/golden/r12-equiv/render.equiv.json (equiv-golden.ts says how they
// were captured from git history).
// Run: npx vitest run src/renderer/views/git-graph/render.equiv.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import path from 'node:path';
import { createRequire } from 'node:module';
import { escapeAttr, escapeHtml } from '../../ui/utils';
import * as RepoSelection from '../../../../shared/src/repo-selection';
import { computeGitGraphLayout } from '../../../../shared/src/git-graph-layout';
import * as R from './render';
import { pageDeps } from './page-deps';
import { equivGolden } from './equiv-golden';
import { invoke } from '../../../../testing/git-graph/kit';
import { narrowed } from '../../../common/narrow';
import { isList } from '../../../common/unknown-values';
import { wireGitGraph } from '../../app/wire/git-graph';
import { wireProjectPage } from '../../app/wire/project-page';
import { wireShell } from '../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

const require = createRequire(import.meta.url);
const eq = equivGolden('render.equiv', ['git-graph-render.js']);
const LEGACY = path.join(eq.legacyDir, 'git-graph-render.js');
// The tests run on the goldens; the legacy file is read only to capture them.
const skip = false;
type Mod = Record<string, (...args: unknown[]) => unknown>;
let L: Mod = {};
const G: Record<string, unknown> = globalThis;

beforeAll(() => {
  // The page's globals, which both read.
  G.escapeAttr = escapeAttr;
  G.escapeHtml = escapeHtml;
  G.RepoSelection = RepoSelection;
  // render.ts asks the page through page-deps.ts. The page of these goldens has no layout module, no icons and
  // (when the test deletes it) no escapeAttr: the stand-ins are what the legacy code did without them.
  const { bindPageDeps, pageLacking } = require('../../../../testing/page-deps.js') as {
    bindPageDeps(deps: object, source?: () => unknown): () => void;
    pageLacking(holder: () => unknown, fallbacks: Record<string, unknown>): () => unknown;
  };
  bindPageDeps(
    pageDeps,
    pageLacking(() => G, {
      PICONS: {},
      escapeAttr: (text: string | number | null | undefined) => String(text ?? ''),
      computeGitGraphLayout: R.gitGraphFallbackLayout,
    }),
  );
  if (eq.capturing) L = require(LEGACY) as Mod;
});
afterAll(() => {
  eq.save();
  for (const name of ['escapeAttr', 'escapeHtml', 'RepoSelection', 'computeGitGraphLayout', 'PICONS']) Reflect.deleteProperty(G, name);
});

const T: Record<string, unknown> = R;
const same = (name: string, ...args: unknown[]) => eq.check(invoke(T, name, ...args), () => invoke(L, name, ...args));

const NOW = new Date(Date.UTC(2026, 0, 1, 15, 30));
const commit = (hash: string, parents: string[], date: string, extra: Record<string, unknown> = {}) => ({ hash, shortHash: hash.slice(0, 7), parents, subject: `Commit ${hash}`, authorName: 'Ada', authorEmail: 'ada@example.com', authorDate: date, commitDate: date, refs: { heads: [], remotes: [], tags: [] }, ...extra });
const COMMITS = [
  commit('m1', ['c2', 'f1'], '2025-12-31T10:00:00Z', { isHead: true, refs: { heads: ['main'], remotes: [{ remote: 'origin', name: 'main' }], tags: ['v1.0'] } }),
  commit('f1', ['c1'], '2025-12-30T10:00:00Z', { refs: { heads: ['feature/x'], remotes: [{ remote: 'origin', name: 'feature/y' }], tags: [] } }),
  commit('c2', ['c1'], '2025-12-29T10:00:00Z'),
  commit('c1', [], '2025-12-28T10:00:00Z', { refs: { heads: [], remotes: [], tags: [{ name: 'v0.1' }] } }),
];
const STASHES = [
  { hash: 'st0abcdef12', baseCommitHash: 'c2', date: '2025-12-29T12:00:00Z', message: 'WIP on main: <x>', index: 0 },
  { hash: 'st1abcdef12', baseCommitHash: 'zz', date: '2025-12-29T13:00:00Z', message: 'orphan', index: 1 },
  { hash: 'st2abcdef12', baseCommitHash: 'c1', date: '2026-01-01T00:00:00Z', message: '', index: 2 },
];

test('dates: relative, every format, full date, bad values', { skip }, () => {
  for (const offset of [-5e9, -1000, 0, 30_000, 50_000, 61_000, 3_600_000, 90_000_000, 40 * 86_400_000, 400 * 86_400_000, 2000 * 86_400_000]) {
    same('gitGraphFormatRelative', new Date(NOW.getTime() - offset), NOW);
  }
  for (const format of ['date-time', 'date-only', 'iso', 'iso-date-only', 'relative', undefined]) {
    for (const value of ['2025-03-04T05:06:07Z', 'nonsense', '', null, 0]) same('gitGraphFormatDate', value, format, NOW);
  }
  for (const value of ['2025-03-04T05:06:07Z', 'nonsense']) same('gitGraphFormatFullDate', value);
});

test('layout input: stashes, orphan stash, uncommitted on top, keys and merges of several repositories', { skip }, () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  try {
    same('gitGraphBuildLayoutInput', COMMITS, STASHES, { changeCount: 3 }, 'm1');
    same('gitGraphBuildLayoutInput', COMMITS, [], null, null);
    same('gitGraphBuildLayoutInput', null, null, {}, null);
  } finally {
    vi.useRealTimers();
  }
  same('gitGraphRepoKey', 'r1', 'abc');
  for (const key of ['r0:abc', 'r12:#uncommitted', 'abc', '', null, undefined, 'x0:abc']) {
    same('gitGraphSplitKey', key);
    same('gitGraphPlainHash', key);
  }
  same('gitGraphNamespaceRows', COMMITS, 'r1', '/work/api');
  same('gitGraphNamespaceRows', null, 'r1', '/work/api');
  for (const order of ['date', 'author-date', 'topo']) {
    for (const row of [COMMITS[0], { kind: 'uncommitted' }, { hash: 'x' }, { authorDate: '2025-01-01T00:00:00Z' }]) same('gitGraphRowRank', row, order);
  }
  const slices = [
    { tag: 'r0', path: '/work/shop', rawCommits: COMMITS.slice(0, 2), stashes: [], uncommitted: null, headHash: 'm1', hasMore: true },
    { tag: 'r1', path: '/work/api', rawCommits: [commit('a1', [], '2025-12-30T11:00:00Z')], stashes: [], uncommitted: null, headHash: 'a1', hasMore: false },
  ];
  same('gitGraphMergeSlices', slices, 'date');
  same('gitGraphMergeSlices', slices, 'author-date');
  same('gitGraphMergeSlices', [], 'date');
});

test('layout resolution: fallback without the page global, the global with it', { skip }, () => {
  same('gitGraphFallbackLayout', COMMITS);
  same('gitGraphFallbackLayout', null);
  expect(R.gitGraphResolveLayoutFn()).toBe(R.gitGraphFallbackLayout);
  if (eq.capturing) expect(invoke(L, 'gitGraphResolveLayoutFn')).toBe(L.gitGraphFallbackLayout);
  G.computeGitGraphLayout = computeGitGraphLayout;
  try {
    expect(R.gitGraphResolveLayoutFn()).toBe(computeGitGraphLayout);
    if (eq.capturing) expect(invoke(L, 'gitGraphResolveLayoutFn')).toBe(computeGitGraphLayout);
  } finally {
    delete G.computeGitGraphLayout;
  }
});

test('graph SVG: styles, palettes, measured rows, stash/uncommitted/head/merge nodes, unloaded parents', { skip }, () => {
  const rows = [{ hash: '#uncommitted', kind: 'uncommitted', parents: ['m1'] }, ...COMMITS.slice(0, 3), { hash: 's1', kind: 'stash', parents: ['c2'] }];
  const layout = computeGitGraphLayout(rows, 'date');
  for (const opts of [{}, { style: 'angular' }, { palette: ['#111', 'red"<x>'] }, { uncommittedChangesStyle: 'closed' }, { rowHeight: 30, laneWidth: 20 }, { rowY: [10, 40, 90, 120, 150], height: 200, bendHeight: 30 }, { rowY: [1, 2] }]) same('gitGraphRenderGraphSvg', rows, layout, opts);
  same('gitGraphRenderGraphSvg', rows, [], undefined);
  same('gitGraphRenderGraphSvg', [], [], {});
  for (const [palette, index] of [
    [null, 0],
    [[], 5],
    [['#a', '#b'], -3],
    [['x"y'], 7],
  ] as const)
    same('gitGraphPaletteColor', palette, index);
});

test('pills, icons, row classes, diff stats, badges, avatars, signatures, markdown', { skip }, () => {
  for (const c of COMMITS) {
    for (const opts of [{}, { combineLocalAndRemote: false }, { headBranchName: 'main' }, { headBranchName: 'other' }]) same('gitGraphRenderRefPills', c, opts);
  }
  same(
    'gitGraphRenderRefPills',
    {
      hash: 'h"<',
      isHead: true,
      refs: {
        heads: ['a"b<c>', null, { name: 'n' }],
        remotes: [
          { remote: 'o<', name: 'a"b<c>' },
          { remote: 'up', name: 'z' },
        ],
        tags: ['t&1', { name: '' }],
      },
    },
    {},
  );
  same('gitGraphRenderRefPills', { hash: 'x' });
  for (const name of ['branch', 'tag', 'selectAll', 'selectNone', 'more', 'compare', 'popOut', 'maximize', 'nope']) {
    same('gitGraphIcon', name);
    same('gitGraphIcon', name, 20);
  }
  G.PICONS = { branch: (s: number) => `<i data-size="${s}"></i>` };
  try {
    same('gitGraphIcon', 'branch', 9);
    same('gitGraphIcon', 'tag', 9);
  } finally {
    delete G.PICONS;
  }
  for (const entry of ['main', { name: 'x' }, null, undefined]) same('gitGraphRefName', entry);
  for (const row of [{ parents: ['a', 'b'] }, { parents: ['a', 'b'], kind: 'stash' }, { kind: 'uncommitted' }, { parents: ['a'], isAncestorOfHead: false }, { selected: true, compareSelected: true }])
    for (const opts of [{}, { muteMergeCommits: false }, { muteNonAncestors: true }, undefined]) same('gitGraphRowClasses', row, opts);
  for (const file of [{ insertions: 3, deletions: 1 }, { insertions: 0, deletions: 0 }, { insertions: 2 }, { deletions: 4 }]) same('gitGraphDiffStatHtml', file);
  for (const status of ['added', 'modified', 'deleted', 'renamed', 'untracked', 'conflicted', 'other', '']) {
    same('gitGraphAccessibilityBadge', status);
    // The legacy file had the same badge under a second name, which nothing asks for.
    eq.check(invoke(T, 'gitGraphAccessibilityBadge', status), () => invoke(L, 'gitGraphStatusBadge', status));
    same('gitGraphFileStatusGlyph', status);
  }
  for (const [email, url, opts] of [
    ['Ada@Example.com ', null, {}],
    ['', '', { size: 24 }],
    [null, 'https://example.com/a?b="c"', { size: 20 }],
    ['zed@x', 'u', undefined],
  ] as const)
    same('gitGraphAvatarHtml', email, url, opts);
  for (const status of ['G', 'U', 'B', 'X', 'Y', 'R', 'E', 'N', 'Q']) {
    same('gitGraphSignatureStatusBucket', status);
    same('gitGraphSignatureBadgeHtml', { status });
    same('gitGraphSignatureBadgeHtml', { status, signer: 'Ada <ada@x>' });
  }
  same('gitGraphSignatureBadgeHtml', null);
  same('gitGraphSignatureBadgeHtml', {});
  for (const text of ['***a*** **b** *c* `d`', 'snake_case *not*word 2*3*4', 'a **b\nc** `e\nf`', '']) same('gitGraphRenderMarkdownInline', text);
});

test('without escapeAttr on the page, pills/avatars/badges keep the text as it is (the legacy guard)', { skip }, () => {
  delete G.escapeAttr;
  try {
    same('gitGraphRenderRefPills', COMMITS[0], {});
    same('gitGraphAvatarHtml', 'a"b', 'u"v', {});
    same('gitGraphSignatureBadgeHtml', { status: 'G', signer: '<x>' });
  } finally {
    G.escapeAttr = escapeAttr;
  }
});

test('the constants', { skip }, () => {
  for (const name of ['GG_DEFAULT_PALETTE', 'GG_ROW_HEIGHT', 'GG_LANE_WIDTH', 'GG_UNCOMMITTED_COLOR']) {
    eq.check(T[name], () => Reflect.get(L, name));
  }
  const legacyNames = narrowed(
    eq.next(() => Object.keys(L)),
    isList,
    'the names the legacy file had',
  ).map(String);
  expect(legacyNames.filter((name) => !(name in R))).toEqual(['gitGraphStatusBadge']);
});
