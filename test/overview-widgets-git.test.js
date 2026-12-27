// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of Git and Mercurial (shared/src/overview/widgets/{git,git-graph,git-words,worktrees,hg}.ts): each folder
// with what is not committed in it, the graph, the days, the worktrees and which of them can go.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { SOURCE_LABELS } = require('../shared/src/overview/sources');
const { graphsOf } = require('../shared/src/overview/widgets/git');
const { commitTitle, refsShown } = require('../shared/src/overview/widgets/git-graph');
const { agoLong, branchText, countText, linesText, upstreamText } = require('../shared/src/overview/widgets/git-words');
const { HOUR, NOW, partOf, rowsOf, SHOP, viewIn, without, wrongStates } = require('../testing/overview-rig');

const API = '/work/api';
const inShop = { key: SHOP, name: 'shop', service: 'git', repoPath: SHOP };
const inApi = { key: API, name: 'api', service: 'git', repoPath: API };
const shop = (items, rest = {}) => partOf(items, { ...inShop, ...rest });
const api = (items, rest = {}) => partOf(items, { ...inApi, ...rest });
const broken = { failed: { message: 'No answer.' } };
const never = { readAt: null, ...broken };
const upstream = (ahead, behind) => ({ name: 'origin/main', ahead, behind });
const state = (rest = {}) => ({ branch: 'main', head: 'abcdef0123', upstream: upstream(0, 0), fetchedAt: null, changed: 0, isLeast: false, conflicts: 0, added: null, removed: null, files: [], ...rest });
const changedFile = (path, rest = {}) => ({ path, oldPath: null, code: ' M', kind: 'modified', side: 'unstaged', added: 3, removed: 1, ...rest });
const commit = (hash, rest = {}) => ({ hash, parents: [], subject: `Commit ${hash}`, author: 'ada', at: NOW - HOUR, refs: [], ...rest });
const tree = (branch, rest = {}) => ({ path: `/work/${branch}`, name: branch, branch, head: 'abcdef0123', isMain: false, isLocked: false, isMissing: false, isModified: false, upstream: null, sessions: [], ...rest });
const merged = (branch, rest = {}) => ({ path: `/work/${branch}`, branch, head: 'abcdef0123', base: 'main', repository: SHOP, ...rest });
const changeset = (hash, rest = {}) => ({ hash, subject: `Change ${hash}`, author: 'ada', at: NOW - HOUR, ...rest });
const hgState = (rest = {}) => ({ branch: 'default', changed: 0, conflicts: 0, changesets: [changeset('1')], hasMore: false, ...rest });
const inGit = (view, repoPath) => ({ op: 'open-tab', tab: 'git', view, repoPath });
const retry = (source) => ({ label: 'Retry', action: { op: 'read-again', sources: [source] } });

test('all of them say when they are being read, off or failed', () => {
  assert.deepEqual(wrongStates('repos', { git: { parts: [shop([state()])] } }), []);
  assert.deepEqual(wrongStates('changes', { git: { parts: [shop([state({ changed: 1, files: [changedFile('a')] })])] } }), []);
  assert.deepEqual(wrongStates('graph', { graph: { parts: [shop([commit('1')])] } }), []);
  assert.deepEqual(wrongStates('heat', { days: { today: '2026-12-23', from: '2026-12-21', parts: [shop([{ day: '2026-12-22', count: 1 }], { total: 1 })] } }), []);
  assert.deepEqual(wrongStates('worktrees', { worktrees: { parts: [shop([tree('a')])] } }), []);
  assert.deepEqual(wrongStates('cleanup', { merged: { parts: [shop([merged('a')])] }, worktrees: { parts: [shop([tree('a')])] } }), []);
  assert.deepEqual(wrongStates('hg', { hg: { parts: [shop([hgState()])] } }), []);
});

test('with nothing to show each says so, and never when a repository could not be read', () => {
  const none = [
    ['repos', 'git', 'No repositories'],
    ['changes', 'git', 'Nothing to commit'],
    ['graph', 'graph', 'No commits yet'],
    ['worktrees', 'worktrees', 'No worktrees'],
    ['hg', 'hg', 'No Mercurial repositories'],
    ['heat', 'days', 'No commits in 26 weeks'],
    ['cleanup', 'merged', 'Nothing to clean up'],
  ];
  for (const [id, source, empty] of none) {
    const valuesOf = (parts) => ({ worktrees: { parts: [] }, [source]: { parts, today: '2026-12-23', from: '2026-12-21' } });
    assert.deepEqual(viewIn(id, valuesOf([])), { state: 'empty', text: empty });
    assert.deepEqual(viewIn(id, valuesOf([shop([], never)])), { state: 'error', text: `Could not read ${SOURCE_LABELS[source]}`, why: 'shop: No answer.', act: retry(source) });
  }
});

test('the words of Git: a branch or a commit, how far from its upstream, how many lines', () => {
  assert.deepEqual([branchText('main', null), branchText(null, 'abcdef0123'), branchText(null, null)], ['main', 'detached at abcdef0', 'no branch']);
  assert.deepEqual([null, upstream(null, null), upstream(1, null), upstream(1200, 0)].map(upstreamText), ['no upstream', 'upstream is gone', 'upstream is gone', '↑1,200 ↓0']);
  assert.deepEqual(
    [
      [12, 3],
      [12, 0],
      [0, 3],
      [null, null],
      [0, 0],
    ].map(([added, removed]) => linesText({ added, removed })),
    ['+12 −3', '+12', '−3', '', ''],
  );
  assert.deepEqual([countText(1, 'file'), countText(1, 'file', true), countText(2000, 'file')], ['1 file', '1+ files', '2,000 files']);
  assert.deepEqual([agoLong(NOW, NOW), agoLong(NOW - HOUR, NOW), agoLong(NaN, NOW)], ['just now', '1h ago', '']);
});

test('a folder says what is not committed and how far it is from its upstream, as of the last fetch', () => {
  const rowIn = (one, part = {}) => {
    const [row] = rowsOf(viewIn('repos', { git: { parts: [shop([one], part)] } }));
    assert.equal(row.icon, 'folder');
    return [row.text, without(row, 'key', 'open', 'icon', 'text')];
  };
  assert.deepEqual(rowIn(state()), ['shop · main', { tone: 'good', state: 'clean · ↑0 ↓0' }]);
  assert.deepEqual(rowIn(state({ upstream: upstream(2, 1), fetchedAt: NOW - 2 * HOUR })), ['shop · main', { tone: 'neutral', state: 'clean · ↑2 ↓1', detail: 'fetched 2h ago' }]);
  assert.deepEqual(rowIn(state({ upstream: null, fetchedAt: NOW, changed: 3 })), ['shop · main', { tone: 'warn', state: '3 changed · no upstream' }]);
  assert.deepEqual(rowIn(state({ changed: 60, isLeast: true, upstream: upstream(0, 1) })), ['shop · main', { tone: 'warn', state: '60+ changed · ↑0 ↓1' }]);
  assert.deepEqual(rowIn(state({ changed: 3, conflicts: 2 })), ['shop · main', { tone: 'bad', state: '2 conflicts · ↑0 ↓0' }]);
  assert.deepEqual(rowIn(state({ branch: 'main', head: null, upstream: null })), ['shop · main', { tone: 'neutral', state: 'clean · no commits yet' }]);
  assert.deepEqual(rowIn(state(), { readAt: NOW - HOUR, ...broken }), ['shop · main', { tone: 'good', state: 'clean · ↑0 ↓0', detail: 'as of 13:05' }]);
});

test('two worktrees of a repository are two folders; one that cannot be read leaves the others', () => {
  const view = viewIn('repos', { git: { parts: [shop([state()]), shop([state({ branch: 'fix' })], { key: '/work/fix', name: 'fix' }), api([], never)] } });
  assert.deepEqual(
    rowsOf(view).map(({ key, open }) => [key, open]),
    [
      [SHOP, inGit('history', SHOP)],
      ['/work/fix', inGit('history', SHOP)],
    ],
  );
  assert.deepEqual([view.count, view.total, view.isLeast, view.asOf], ['2+ folders', 2, true, undefined]);
  assert.deepEqual(view.trouble, { text: '1 of 3 repositories could not be read', why: 'api: No answer.', act: retry('git') });
  assert.equal(viewIn('repos', { git: { parts: [shop([state()], { readAt: NOW - HOUR, ...broken }), api([state()])] } }).asOf, NOW - HOUR);
});

test('a changed file says what happened to it and where it is, and opens on its changes', () => {
  const rowIn = (one) => rowsOf(viewIn('changes', { git: { parts: [shop([state({ changed: 1, files: [one] })])] } }))[0];
  for (const [one, says] of [
    [changedFile('src/cart.ts'), { tone: 'neutral', text: 'cart.ts', detail: 'src', meta: '+3 −1' }],
    [changedFile('cart.ts', { added: null, removed: null }), { tone: 'neutral', text: 'cart.ts' }],
    [changedFile('a.ts', { kind: 'conflicted', added: null, removed: null }), { tone: 'bad', text: 'a.ts', state: 'conflict' }],
    [changedFile('docs/new/', { kind: 'untracked', added: null, removed: null }), { tone: 'neutral', text: 'new/', detail: 'new · docs', meta: 'new' }],
    [changedFile('b.ts', { kind: 'renamed', oldPath: 'a.ts' }), { tone: 'neutral', text: 'b.ts', detail: 'renamed · was a.ts', meta: '+3 −1' }],
    [changedFile('b.ts', { kind: 'deleted', added: 0, removed: 9 }), { tone: 'neutral', text: 'b.ts', detail: 'deleted', meta: '−9' }],
    [changedFile('b.png', { kind: 'added', added: null, removed: null }), { tone: 'neutral', text: 'b.png', detail: 'new', meta: 'new' }],
  ]) {
    const { path, oldPath, code, kind, side } = one;
    assert.deepEqual(rowIn(one), { key: `${SHOP}:${path}`, icon: 'file', ...says, open: { op: 'open-changes', vcs: 'git', repoPath: SHOP, file: { path, oldPath, code, kind, side } } });
  }
});

test('the changes of several repositories stand under the name of each', () => {
  const parts = [shop([state({ changed: 1, added: 3, removed: 1, files: [changedFile('a.ts')] })]), api([state({ branch: null, changed: 60, isLeast: true, added: 10, removed: 2, files: [changedFile('b.ts')] })]), shop([state()], { key: '/work/fix', name: 'fix' })];
  const view = viewIn('changes', { git: { parts } });
  const heading = (key, text, meta) => ({ key, isHeading: true, icon: 'folder', text, meta, open: { op: 'open-changes', vcs: 'git', repoPath: key } });
  const rows = rowsOf(view);
  assert.deepEqual([rows[0], rows[2]], [heading(SHOP, 'shop · main', '1 file · +3 −1'), heading(API, 'api · detached at abcdef0', '60+ files · +10 −2')]);
  assert.deepEqual(
    rows.map(({ indent }) => indent),
    [undefined, 1, undefined, 1],
  );
  assert.deepEqual([view.count, view.total, view.isLeast], ['61+ files · +13 −3', 61, true]);
});

test('the lines of all the folders are left out when those of one are not known', () => {
  const changesIn = (...parts) => viewIn('changes', { git: { parts } });
  const one = (rest) => state({ changed: 2, added: 5, removed: 0, files: [changedFile('a')], ...rest });
  assert.equal(changesIn(shop([one()]), api([one()])).count, '4 files · +10');
  assert.equal(changesIn(shop([one()]), api([one({ added: null })])).count, '4 files');
  assert.equal(changesIn(shop([one({ removed: null })])).count, '2 files · +5');
  const view = changesIn(shop([one()], { readAt: NOW - HOUR, ...broken }), api([], never));
  assert.deepEqual([view.count, view.asOf, view.trouble.text, rowsOf(view)[0].detail], ['2+ files', NOW - HOUR, '2 of 2 repositories could not be read', 'as of 13:05']);
});

test('the graph draws one repository at a time, of those with commits', () => {
  const graphOf = (...parts) => viewIn('graph', { graph: { parts } });
  assert.deepEqual(graphOf(shop([commit('1')]), api([])), { state: 'ready', body: { kind: 'own' }, count: 'shop' });
  assert.equal(graphOf(shop([commit('1')]), api([commit('2')])).count, '2 folders');
  const view = graphOf(shop([commit('1')], { readAt: NOW - HOUR, ...broken }));
  assert.deepEqual([view.asOf, view.trouble.text], [NOW - HOUR, 'Could not read the commits']);
  assert.deepEqual(
    graphsOf({ parts: [shop([]), api([commit('2')])] }).map(({ name }) => name),
    ['api'],
  );
});

test('a commit shows what is checked out, then its branches, and a remote one only where it says more', () => {
  const refs = [
    ['remote', 'origin/main'],
    ['tag', 'v1'],
    ['branch', 'fix'],
    ['remote', 'origin/other'],
    ['head', 'main'],
  ].map(([kind, name]) => ({ kind, name }));
  assert.deepEqual(refsShown(refs, 3), {
    shown: [
      { kind: 'head', name: 'main' },
      { kind: 'branch', name: 'fix' },
      { kind: 'tag', name: 'v1' },
    ],
    more: 1,
  });
  assert.deepEqual(refsShown([], 2), { shown: [], more: 0 });
  assert.equal(commitTitle(commit('abcdef0123', { refs: refs.slice(1, 3) }), NOW), 'Commit abcdef0123\nv1, fix\nada · 1h ago · abcdef0');
  assert.equal(commitTitle(commit('abcdef0123', { subject: '', author: '' }), NOW), '1h ago · abcdef0');
});

test('a day of the last weeks is darker the more commits it has, against the others', () => {
  const day = (date, count) => ({ day: `2026-12-${date}`, count });
  const heatOf = (parts, today = '2026-12-23', from = '2026-12-14') => viewIn('heat', { days: { today, from, parts } });
  const items = [day(14, 1), day(15, 2), day(16, 3), day(17, 100), day(18, 0)];
  const view = heatOf([shop(items, { total: 106 }), api([day(14, 1)], { total: 1 })]);
  const { cells, ...body } = view.body;
  assert.deepEqual(body, { kind: 'strip', rowsPerColumn: 7, caption: '107 commits in 26 weeks' });
  assert.deepEqual(
    cells.map(({ level }) => level),
    [1, 1, 2, 3, 0, 0, 0, 0, 0, 0],
  );
  assert.deepEqual(
    [cells[0], cells[4]],
    [
      { key: '2026-12-14', level: 1, title: 'Mon, Dec 14: 2 commits' },
      { key: '2026-12-18', level: 0, title: 'Fri, Dec 18: no commits' },
    ],
  );
  // Four different days have the four levels, over the end of a month too.
  const levels = heatOf(
    [
      shop(
        [1, 2, 3, 4, 5].map((count, index) => ({ day: `2026-12-0${index + 1}`, count })),
        { total: 15 },
      ),
    ],
    '2026-12-05',
    '2026-11-30',
  ).body.cells;
  assert.deepEqual(
    levels.map(({ key, level }) => [key.slice(5), level]),
    [
      ['11-30', 0],
      ['12-01', 1],
      ['12-02', 1],
      ['12-03', 2],
      ['12-04', 3],
      ['12-05', 4],
    ],
  );
  const part = heatOf([shop([day(14, 1)], { total: 1 }), api([], never)]);
  assert.deepEqual([part.body.caption, part.trouble.text], ['1+ commits in 26 weeks', '1 of 2 repositories could not be read']);
});

test('a worktree says who works in it and what is not committed; the main one is first, then those at work', () => {
  const items = [
    tree('gone', { isMissing: true }),
    tree('clean', { upstream: upstream(0, 0) }),
    tree('dirty', { isModified: true, upstream: upstream(2, 0) }),
    tree('unknown', { isModified: null, isLocked: true }),
    tree('busy', { sessions: [{ id: 'a', title: '' }] }),
    tree('team', {
      sessions: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    }),
    tree('main', { isMain: true, name: 'shop' }),
  ];
  const view = viewIn('worktrees', { worktrees: { parts: [shop(items)] } });
  assert.deepEqual(
    rowsOf(view).map(({ text, icon, detail, state: says, tone }) => [text, icon, detail, says, tone]),
    [
      ['main', 'folder', 'no session · in shop', 'clean', 'good'],
      ['busy · a session', 'session', 'in busy', 'clean', 'good'],
      ['team · 2 sessions', 'session', 'in team', 'clean', 'good'],
      ['dirty', 'branch', 'no session · in dirty', 'modified · ↑2 ↓0', 'warn'],
      ['clean', 'branch', 'no session · in clean', 'clean', 'good'],
      ['unknown', 'branch', 'no session · locked · in unknown', 'not read', 'neutral'],
      ['gone', 'branch', 'no session · in gone', 'folder missing', 'bad'],
    ],
  );
  assert.deepEqual([view.count, view.total, rowsOf(view)[0].open, rowsOf(view)[0].key], ['7', 7, inGit('worktrees', SHOP), '/work/main']);
  assert.equal(rowsOf(viewIn('worktrees', { worktrees: { parts: [shop([tree('a', { isMissing: true, upstream: upstream(0, 3) })])] } }))[0].state, 'folder missing · ↑0 ↓3');
});

test('the worktrees of several repositories stand under the name of each', () => {
  const view = viewIn('worktrees', { worktrees: { parts: [shop([tree('a')]), api([tree('b')], { readAt: NOW - HOUR, ...broken }), shop([], { key: 'x', name: 'x' })] } });
  assert.deepEqual(
    rowsOf(view).map(({ text, isHeading, indent, detail }) => [text, isHeading, indent, detail]),
    [
      ['shop', true, undefined, undefined],
      ['a', undefined, 1, 'no session · in a'],
      ['api', true, undefined, undefined],
      ['b', undefined, 1, 'as of 13:05 · no session · in b'],
    ],
  );
  assert.deepEqual([rowsOf(view)[0].meta, rowsOf(view)[0].open, view.asOf, view.trouble.text], ['1', inGit('worktrees', SHOP), NOW - HOUR, '1 of 3 repositories could not be read']);
});

test('only a worktree that is still as it was looked at is said to be merged, and it is removed in its own list', () => {
  const cleanupOf = (now, item = merged('a'), rest = {}) => viewIn('cleanup', { merged: { parts: [shop([item], rest)] }, worktrees: { parts: [shop(now)] } });
  const open = { op: 'open-merged', repoPath: SHOP, mainPath: SHOP };
  const row = { key: '/work/a', icon: 'merge', text: 'a', buttons: [{ label: 'Remove…', action: open }], open };
  assert.deepEqual(cleanupOf([tree('a')]), { state: 'ready', count: '1', total: 1, body: { kind: 'rows', rows: [{ ...row, state: 'merged', tone: 'good', detail: 'into main · in a' }] } });
  assert.deepEqual(rowsOf(cleanupOf([tree('a', { sessions: [{ id: 's', title: 'Mend it' }] })])), [{ ...row, state: 'in use', tone: 'busy', detail: 'merged into main · used by Mend it · in a' }]);
  for (const change of [{ head: 'fff' }, { branch: 'b' }, { isModified: true }, { isModified: null }, { isLocked: true }, { isMissing: true }]) {
    assert.deepEqual(cleanupOf([tree('a', { path: '/work/a', ...change })]), { state: 'empty', text: 'Nothing to clean up' }, JSON.stringify(change));
  }
  assert.equal(cleanupOf([]).state, 'empty');
});

test('what can go is uncertain while a repository cannot be read', () => {
  const view = viewIn('cleanup', { merged: { parts: [shop([merged('a')], { readAt: NOW - HOUR, ...broken })] }, worktrees: { parts: [shop([tree('a')])] } });
  assert.deepEqual([view.count, view.isLeast, view.asOf, view.trouble], ['1', undefined, NOW - HOUR, { text: 'Could not read the merged worktrees', why: 'shop: No answer.', act: retry('merged') }]);
  // How the worktrees were before is no ground to say that one can go.
  const old = viewIn('cleanup', { merged: { parts: [shop([merged('a'), merged('b', { path: '/work/b' })])] }, worktrees: { parts: [shop([tree('a')]), api([tree('b')], broken)] } });
  assert.deepEqual([rowsOf(old).map(({ text }) => text), old.count, old.isLeast, old.trouble.act], [['a'], '1+', true, retry('worktrees')]);
  assert.equal(viewIn('cleanup', { merged: { parts: [shop([merged('a')], { isCut: true })] }, worktrees: { parts: [shop([tree('a')])] } }).count, '1+');
});

test('a Mercurial repository has its state and its latest changesets under it, a few where there are several', () => {
  const four = ['1', '2', '3', '4'].map((hash) => changeset(hash));
  const one = viewIn('hg', { hg: { parts: [shop([hgState({ changesets: [...four, changeset('abcdef0123456789', { subject: '' })] })], { service: 'hg' })] } });
  const open = { op: 'open-tab', tab: 'hg', view: 'history', repoPath: SHOP };
  assert.deepEqual(rowsOf(one).slice(0, 2), [
    { key: SHOP, icon: 'folder', state: 'clean', tone: 'good', text: 'shop · default', open },
    { key: `${SHOP}:1`, icon: 'commit', text: 'Change 1', detail: 'ada', meta: '1h', indent: 1, open: { op: 'open-commit', vcs: 'hg', repoPath: SHOP, hash: '1' } },
  ]);
  assert.deepEqual([rowsOf(one).at(-1).text, one.count, one.total, one.isLeast], ['abcdef012345', '1 repository', 6, undefined]);
  const several = viewIn('hg', { hg: { parts: [shop([hgState({ changesets: four })]), api([hgState({ changed: 2 })], { readAt: NOW - HOUR, ...broken })] } });
  assert.deepEqual(
    rowsOf(several).map(({ text, state: says }) => [text, says]),
    [
      ['shop · default', 'clean'],
      ['Change 1', undefined],
      ['Change 2', undefined],
      ['Change 3', undefined],
      ['api · default', '2 changed'],
      ['Change 1', undefined],
    ],
  );
  assert.deepEqual([rowsOf(several)[4].open, rowsOf(several)[4].detail], [{ op: 'open-changes', vcs: 'hg', repoPath: API }, 'as of 13:05']);
  assert.deepEqual([several.count, several.isLeast, several.asOf, several.trouble.text], ['2 repositories', true, NOW - HOUR, '1 of 2 repositories could not be read']);
  assert.equal(viewIn('hg', { hg: { parts: [shop([hgState({ hasMore: true })])] } }).isLeast, true);
  assert.equal(viewIn('hg', { hg: { parts: [shop([hgState()]), api([], never)] } }).count, '1+ repositories');
});
