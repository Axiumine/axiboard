// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Mercurial's shares in the Worktrees view, in its words and with what it can do; and a branch's impact.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Answers } from '../support/fake-link';
import { keys, listing, type Opened } from './git-fixtures';
import { at, repositories, view } from './worktrees-fixtures';

const HG: Answers = { 'get-project-vcs': { ok: true, git: false, hg: true } };

const hg = (extra: Answers = {}, options = {}): Promise<Opened> => view({ ...HG, ...extra }, options);

test('a share offers no lock, repair or prune, and no upkeep of records', async () => {
  const opened = await hg();
  await at(opened, 2);
  const menu = await keys(opened, '.');
  assert.match(menu, /Move…/);
  assert.doesNotMatch(menu, /Lock…|Repair|Impact/);
  await keys(opened, 'escape', 'l', 'p');
  assert.equal(opened.link.callsOf('worktree-lock').length + opened.link.callsOf('worktree-prune-preview').length, 0);
  await at(opened, 0);
  await keys(opened, 'home', '.');
  assert.doesNotMatch(await opened.see(), /Prune…|Repair all/);
  assert.match(await opened.see(), /bookmark is merged/);
  await opened.destroy();
});

test('the filters and the order are those Mercurial has', async () => {
  const opened = await hg();
  await keys(opened, 'f');
  await opened.type('unpushed');
  assert.match(await opened.see(), /Nothing matches/);
  await keys(opened, 'escape', 'f');
  await opened.type('locked');
  assert.match(await opened.see(), /Nothing matches/);
  assert.match(await keys(opened, 'escape', 's'), /Repository order/);
  await opened.destroy();
});

test('a new share and a removal are about bookmarks', async () => {
  const opened = await hg();
  await at(opened, 2);
  assert.match(await keys(opened, 'n'), /Bookmark name/);
  await keys(opened, 'escape');
  await at(opened, 2);
  assert.match(await keys(opened, 'd'), /Also delete the bookmark feat/);
  assert.match(await opened.see(), /Mercurial ignores there/);
  await opened.destroy();
});

test('ticked and merged shares speak of their bookmarks', async () => {
  const opened = await hg({ 'get-project-worktrees': listing(repositories) });
  await at(opened, 2);
  await keys(opened, 'space');
  assert.match(await keys(opened, 'd'), /Remove them with their bookmarks/);
  assert.match(await keys(opened, 'down', 'down', 'down', 'return'), /Mercurial cannot bring them back[\s\S]*Mercurial ignores there/);
  await keys(opened, 'escape');
  await at(opened, 0);
  await keys(opened, 'home', '.');
  await opened.type('Remove merged');
  assert.match(await keys(opened, 'return'), /Also delete their bookmarks/);
  await opened.destroy();
});

test('the impact of a branch is opened for an attached worktree alone', async () => {
  const opened = await view();
  await at(opened, 2);
  await keys(opened, '.');
  await opened.type('Impact in Node Knowledge');
  assert.match(await keys(opened, 'return'), /Attach this worktree/);
  await at(opened, 5);
  await keys(opened, '.');
  await opened.type('Impact in Node Knowledge');
  await keys(opened, 'return');
  assert.deepEqual(opened.place().target.focusOn, { tab: 'impact', against: 'branch' });
  assert.equal(opened.place().target.folder, '/links/in');
  await opened.destroy();
});
