// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History's Branches list, its settings and columns, and its jumps.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commit, graphData, hashOf, keys, open, repository, type Opened } from './git-fixtures';
import { answers, asked, branchesAsked, choose, cursorOn, down, MERGE, settingsOf, tagsAsked, view, written } from './git-history-fixtures';
import { notice } from './screen';

test('the Branches list ticks, takes all, none and the inverse, sorts and shows remotes, and keeps it all', async () => {
  const opened = await view();
  const listed = await keys(opened, 'b');
  assert.match(listed, /All branches · Show Remote: on · A→Z/);
  assert.match(listed, /\[x\] feat/);
  assert.match(listed, /\[x\] origin\/main/);
  assert.match(await keys(opened, 'space'), /Branches: 2 branches/);
  assert.deepEqual(written(opened).at(-1), { branchDropdownSelection: ['main', 'origin/main'] });
  assert.deepEqual(branchesAsked(opened), ['main', 'origin/main']);
  assert.match(await keys(opened, 'd'), /Branches: None/);
  assert.match(await keys(opened, 'i'), /Branches: 3 branches/);
  await keys(opened, 'a');
  assert.equal(branchesAsked(opened), 'all');
  assert.match(await keys(opened, 's'), /Z→A/);
  await keys(opened, 's');
  assert.match(await keys(opened, 'r'), /Show Remote: off/);
  assert.deepEqual(written(opened).at(-1), { showRemoteBranches: false });
  assert.doesNotMatch(await opened.see(), /origin\/main/);
  assert.match(await keys(opened, 'down', 'return'), /1 branch/);
  assert.match(await keys(opened, 'escape'), /commit merge/);
  await opened.destroy();
});

test('the key line says that Enter ticks, and . has the menu of the branch or tag under the cursor', async () => {
  const opened = await view();
  await keys(opened, 'b');
  // One hint for the two keys that tick.
  const hints = opened.hints();
  assert.match(hints.map(({ keys: on, label }) => `${on} ${label}`).join('  '), /enter(\/space)? tick/);
  assert.ok(!hints.some(({ label }) => label === 'open'));
  // The first name is feat, a local branch that is not checked out.
  const local = await keys(opened, '.');
  assert.match(local, /feat: Checkout Branch/);
  await keys(opened, 'escape');
  // The remote one, with what a remote's branch offers.
  assert.match(await keys(opened, 'down', 'down', '.'), /origin\/main: Delete Remote Branch/);
  await keys(opened, 'escape');
  await keys(opened, 't');
  assert.match(await keys(opened, '.'), /Tag v1: Delete Tag/);
  await keys(opened, 'escape');
  await opened.destroy();
});

test('tags are kept on this terminal, and with no branch selected Select All names them', async () => {
  const opened = await view();
  await keys(opened, 'b', 'd', 't');
  assert.match(await opened.see(), /\[x\] v1/);
  await keys(opened, 'space');
  assert.deepEqual(tagsAsked(opened), ['v2']);
  await keys(opened, 'a');
  assert.deepEqual(tagsAsked(opened), ['v1', 'v2']);
  await keys(opened, 't', 'a', 't', 'a');
  assert.equal(tagsAsked(opened), 'all');
  await opened.click('Branches');
  assert.match(await opened.see(), /feat/);
  await opened.click('Tags');
  assert.match(await opened.see(), /v2/);
  await opened.destroy();
});

test('the list is searched, and Escape clears the search before it closes', async () => {
  const opened = await view();
  await keys(opened, 'b', '/');
  await opened.type('fea');
  const found = await opened.see();
  assert.match(found, /feat/);
  assert.doesNotMatch(found, /\[x\] main/);
  assert.match(await keys(opened, 'escape'), /\[x\] main/);
  await keys(opened, '/');
  await opened.type('zzz');
  await keys(opened, 'escape');
  assert.match(await keys(opened, 'escape'), /commit merge/);
  await opened.destroy();
});

test('with nothing to list, a key acts on nothing', async () => {
  const opened = await view({ 'get-project-git-graph': graphData({ refs: null }) });
  assert.match(await keys(opened, 'b'), /No branches\./);
  await keys(opened, 'space', 'shift+a', 't');
  assert.match(await opened.see(), /No tags\./);
  assert.equal(written(opened).length, 0);
  await opened.destroy();
});

test('each repository has its part of the list, and All and None of its own', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const opened = await view({}, {}, repos);
  await keys(opened, 'o', 'down', 'return', 'b');
  assert.match(await opened.see(), /\[x\] feat +one/);
  await keys(opened, 'shift+d');
  assert.equal(opened.link.callsOf('set-git-graph-repo-config').length, 1);
  assert.match(await opened.see(), /Branches: 3 branches · 2 repos/);
  await keys(opened, 'shift+a');
  assert.match(await opened.see(), /All branches/);
  await opened.destroy();
});

test('Mercurial has no remote branches to show', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: false, hg: true } });
  const listed = await keys(opened, 'b');
  assert.doesNotMatch(listed, /Show Remote/);
  await keys(opened, 'r');
  assert.equal(written(opened).length, 0);
  await opened.destroy();
});

test("a branch is selected or unselected from its commit's menu", async () => {
  const opened = await view();
  await keys(opened, ...down(MERGE), '.');
  await choose(opened, 'main: Unselect in Branches');
  assert.deepEqual(written(opened).at(-1), { branchDropdownSelection: ['feat', 'origin/main'] });
  await keys(opened, '.');
  await choose(opened, 'main: Select in Branches');
  assert.deepEqual(written(opened).at(-1), { branchDropdownSelection: ['feat', 'origin/main', 'main'] });
  await opened.destroy();
});

test('what the settings open a repository with holds until something is picked', async () => {
  const named = await view(settingsOf({ onLoadShowSpecificBranches: ['feat'], branchDropdownSelection: ['main'] }));
  assert.deepEqual(branchesAsked(named), ['feat']);
  await named.destroy();
  const checkedOut = await view(settingsOf({ onLoadShowCheckedOutBranch: true }));
  assert.deepEqual(branchesAsked(checkedOut), ['main']);
  await checkedOut.destroy();
  const detached = await view(settingsOf({ onLoadShowCheckedOutBranch: true }), {}, [repository({ detached: true })]);
  assert.equal(branchesAsked(detached), 'all');
  await detached.destroy();
});

test('the history opens on the checked-out commit when the settings say so', async () => {
  const opened = await view(settingsOf({ onLoadScrollToHead: true }));
  assert.equal(cursorOn(await opened.see(), 'commit merge'), true);
  await opened.destroy();
  const away = await view({ ...settingsOf({ onLoadScrollToHead: true }), 'get-project-git-graph': graphData({ commits: [commit('old', [])] }) });
  assert.equal(cursorOn(await away.see(), 'Uncommitted'), true);
  await keys(away, 'h');
  assert.match(notice(away) ?? '', /not among the rows/);
  await away.destroy();
});

test('jumps to the checked-out commit and to the stashes', async () => {
  const opened = await view();
  assert.equal(cursorOn(await keys(opened, 'h'), 'commit merge'), true);
  assert.equal(cursorOn(await keys(opened, 't'), 'wip'), true);
  assert.equal(cursorOn(await keys(opened, 'end', 'shift+t'), 'wip'), true);
  await opened.destroy();
  const none = await view({ 'get-project-git-graph': graphData({ stashes: [] }) });
  assert.equal(cursorOn(await keys(none, 't', 'shift+t'), 'Uncommitted'), true);
  await none.destroy();
});

test('the columns and dates follow the preferences', async () => {
  const opened = await view({ 'get-git-graph-global-preferences': { preferences: { dateFormat: 'iso-date-only', columnVisibility: { commit: false }, combineLocalAndRemoteBranchLabels: false } } });
  const screen = await opened.see();
  assert.match(screen, /2026-12-01 +Ann/);
  assert.match(screen, /\[main\] \[origin\/main\] <v1>/);
  assert.ok(!screen.includes(hashOf('merge').slice(0, 7)), screen);
  await opened.destroy();
  const bare = await view({ 'get-git-graph-global-preferences': { preferences: { columnVisibility: { date: false, author: false } } } });
  assert.doesNotMatch(await bare.see(), /Ann|Dec 2026/);
  await bare.destroy();
  const full = await view();
  assert.match(await full.see(), /1 Dec 2026 10:00 +Ann +[0-9a-f]{7}/);
  await full.destroy();
});

test('with loading by itself turned off, only shift+m loads more', async () => {
  const opened = await view({ 'get-project-git-graph': graphData({ hasMore: true }), 'get-git-graph-global-preferences': { preferences: { loadMoreAutomatically: false, initialLoad: 50, loadMore: 25 } } });
  assert.match(await opened.see(), /shift\+m loads them/);
  await keys(opened, 'end');
  assert.equal(opened.link.callsOf('get-project-git-graph').length, 1);
  await keys(opened, 'shift+m');
  assert.equal(asked(opened, 'limit'), 75);
  await opened.destroy();
});

test('what is picked of Git is not asked of Mercurial, which has its own', async () => {
  const opened = await view({ 'get-project-vcs': { ok: true, git: true, hg: true } });
  await keys(opened, 'b', 'd', 't', 'space', 'escape');
  assert.deepEqual(branchesAsked(opened), []);
  assert.deepEqual(tagsAsked(opened), ['v2']);
  // The settings are each side's own: Mercurial's have nothing saved.
  opened.link.answer('get-git-graph-repo-config', { config: {} });
  await keys(opened, 'm');
  assert.match(String(opened.link.callsOf('get-project-git-graph').at(-1)?.[0]), /^hg:/);
  assert.equal(branchesAsked(opened), 'all');
  assert.equal(tagsAsked(opened), 'all');
  await opened.destroy();
});

test('unticking a branch with remotes not shown keeps the remote ones selected', async () => {
  const opened = await view(settingsOf({ showRemoteBranches: false }));
  await keys(opened, ...down(MERGE), '.');
  await choose(opened, 'main: Unselect in Branches');
  assert.deepEqual(written(opened).at(-1), { branchDropdownSelection: ['feat', 'origin/main'] });
  await opened.destroy();
});

test('the search of the Branches list reads the names alone, not their boxes', async () => {
  const opened = await view();
  await keys(opened, 'b', '/');
  await opened.type('[x]');
  assert.match(await opened.see(), /Nothing matches/);
  await opened.destroy();
});

/** The colour the words are drawn in. */
const colourOf = (opened: Opened, words: string): string =>
  String(
    opened.setup
      .captureSpans()
      .lines.flatMap((line) => line.spans)
      .find((span) => span.text.startsWith(words))?.fg,
  );

test('each repository of several is named in its own colour', async () => {
  const repos = [repository({ path: '/work/one' }), repository({ path: '/work/two' })];
  const opened = await view({}, {}, repos);
  await keys(opened, 'o', 'down', 'return');
  assert.notEqual(colourOf(opened, 'one '), colourOf(opened, 'two '));
  await opened.destroy();
});

test('many names on a commit do not push its columns off a narrow screen', async () => {
  const names = Array.from({ length: 12 }, (_, at) => `a-long-tag-name-${at}`);
  const opened = await open('git.graph', answers({ 'get-project-git-graph': graphData({ commits: [commit('merge', [], { isHead: true, refs: { heads: [], remotes: [], tags: names } })], stashes: [], uncommitted: null }) }), { width: 80, height: 24 });
  assert.match(await opened.see(), /1 Dec 2026/);
  await opened.destroy();
});
