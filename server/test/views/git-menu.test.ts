// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entries of the History's menu for each kind of row, as the desktop's menus list them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RepoConfig } from '@axiboard/shared/git-graph-options';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import { defaultsOf, type ActionDialog } from '../../src/views/git/action-dialog';
import { openRowMenu, type RowMenu } from '../../src/views/git/graph-menu';
import { linkDialog } from '../../src/views/git/link-dialogs';
import { alwaysAccepts } from '../../src/views/git/commit-dialogs';
import type { ForgePlace } from '../../src/views/git/forge-links';
import type { MenuFacts } from '../../src/views/git/menu-facts';
import { wordedDialog, type Immediate, type MenuDoes } from '../../src/views/git/menu-model';
import { createFakeLink, type FakeLinkOptions } from '../support/fake-link';
import { fakeShell } from '../support/shell-fake';

const row = (extra: Partial<RepoRow> = {}): RepoRow => ({
  kind: 'commit',
  hash: 'c1',
  sha: 'c1',
  shortHash: 'c1',
  parents: ['p1'],
  folder: '/work/app',
  subject: 'Fix #7',
  authorName: 'Ann',
  authorEmail: 'ann@example.com',
  commitDate: '',
  authorDate: '',
  isHead: false,
  refs: { heads: [], remotes: [], tags: [] },
  ...extra,
});

const facts = (extra: Partial<MenuFacts> = {}): MenuFacts => ({
  hg: false,
  defaults: defaultsOf({}),
  remotes: ['origin'],
  remoteList: [{ name: 'origin', url: 'https://example.com/me/app.git' }],
  preferences: {},
  head: { branch: 'main', head: 'h1' },
  rows: [],
  refs: {
    heads: [
      { name: 'main', hash: 'h1', isHead: true, upstream: null },
      { name: 'topic', hash: 'c1', isHead: false, upstream: null },
    ],
    remotes: [{ remote: 'origin', name: 'topic' }],
    tags: [{ name: 'v1.0', annotated: false }],
  },
  config: {},
  untracked: false,
  ...extra,
});

interface Seen {
  readonly titles: string[];
  readonly opened: ActionDialog[];
  readonly ran: Immediate[];
  readonly copied: string[];
  readonly picked: [string, boolean][];
  readonly forged: ForgePlace[];
}

/** Shows the menu of `over` and takes the entry `take`, then says what was offered and done. */
async function menu(over: Partial<RowMenu> & { facts?: MenuFacts }, take = '', options: FakeLinkOptions = {}): Promise<Seen> {
  const seen: Seen = { titles: [], opened: [], ran: [], copied: [], picked: [], forged: [] };
  const shell = fakeShell();
  const does: MenuDoes = {
    link: createFakeLink({}, options),
    dialogs: {
      ...shell.dialogs,
      pick: ({ choices }) => {
        seen.titles.push(...choices.map((choice) => choice.title));
        const at = choices.find((choice) => choice.title === take);
        return Promise.resolve(at?.id ?? null);
      },
    },
    open: (dialog) => {
      seen.opened.push(dialog);
    },
    forge: (place) => {
      seen.forged.push(place);
      return Promise.resolve();
    },
    run: (action) => {
      seen.ran.push(action);
      return Promise.resolve();
    },
    copy: (text) => seen.copied.push(text),
    interactive: () => Promise.resolve(null),
    terminal: () => seen.copied.push('terminal'),
    impact: (against, ref) => {
      seen.copied.push(`${against} ${ref}`);
    },
    changes: () => {
      seen.copied.push('changes');
    },
    branchChanges: () => {
      seen.copied.push('branch changes');
    },
    picks: {
      selected: (name) => name === 'topic',
      set: (name, on) => {
        seen.picked.push([name, on]);
      },
    },
  };
  const own = over.row ?? row();
  await openRowMenu({ id: 'p1', shown: own, row: own, facts: facts(), does, repository: 'p1\n/work/app', base: null, ticked: false, compare: () => undefined, tick: () => undefined, ...over });
  return seen;
}

const REFS = { heads: ['topic'], remotes: [{ remote: 'origin', name: 'topic' }], tags: ['v1.0'] };

test('the checked-out branch alone offers all it has more than its main branch, in Git alone', async () => {
  const head = row({ refs: { heads: ['main'], remotes: [], tags: [] } });
  assert.deepEqual((await menu({ row: head }, 'main: See Branch Changes')).copied, ['branch changes']);
  assert.ok(!(await menu({ row: row({ refs: REFS }) })).titles.includes('topic: See Branch Changes'));
  assert.ok(!(await menu({ row: head, facts: facts({ hg: true }) })).titles.some((title) => title.endsWith('See Branch Changes')));
});

test('a commit with names offers the entries of each, in the desktop order', async () => {
  const { titles } = await menu({ row: row({ refs: REFS }) });
  assert.deepEqual(titles.slice(0, 7), ['Select for Compare', 'Add Tag…', 'Create Branch…', 'Checkout…', 'Cherry Pick…', 'Revert…', 'Merge into current branch…']);
  for (const title of [
    'Reset current branch to this Commit…',
    'Copy Commit Hash to Clipboard',
    'topic: Checkout Branch',
    'topic: Delete Branch…',
    'topic: Rebase current branch on Branch…',
    'topic: Push Branch…',
    'topic: Unselect in Branches Dropdown',
    'origin/topic: Fetch into local branch…',
    'origin/topic: Pull into current branch…',
    'origin/topic: Select in Branches Dropdown',
    'Tag v1.0: Delete Tag…',
    'Tag v1.0: Push Tag…',
    'Open a Terminal for this Repository',
  ])
    assert.ok(titles.includes(title), title);
  // A lightweight tag has no details.
  assert.ok(!titles.includes('Tag v1.0: View Details'));
});

test('the checked-out branch and the tip of it offer no merge, rebase, checkout or delete', async () => {
  const { titles } = await menu({ row: row({ isHead: true, refs: { heads: ['main'], remotes: [], tags: [] } }) });
  for (const title of ['Checkout…', 'Merge into current branch…', 'main: Checkout Branch', 'main: Delete Branch…']) assert.ok(!titles.includes(title), title);
  assert.ok(titles.includes('main: Rename Branch…'));
});

test('the preferences hide entries by their menu and id', async () => {
  const preferences = { contextMenuActionsVisibility: { commit: { addTag: false }, branch: { push: false } } };
  const { titles } = await menu({ row: row({ refs: REFS }), facts: facts({ preferences }) });
  assert.ok(!titles.includes('Add Tag…'));
  assert.ok(!titles.includes('topic: Push Branch…'));
  assert.ok(titles.includes('Create Branch…'));
});

test('each entry does what it says', async () => {
  const on = row({ refs: REFS });
  assert.equal((await menu({ row: on }, 'Add Tag…')).opened[0]?.title, 'Add tag to commit c1');
  assert.equal((await menu({ row: on }, 'Create Branch…')).opened[0]?.title, 'Create Branch');
  assert.equal((await menu({ row: on }, 'Checkout…')).opened[0]?.title, 'Checkout Commit c1');
  assert.equal((await menu({ row: on }, 'Cherry Pick…')).opened[0]?.title, 'Cherry Pick Commit c1');
  assert.equal((await menu({ row: on }, 'Revert…')).ran[0]?.actionId, 'revert');
  assert.equal((await menu({ row: row({ parents: ['a', 'b'] }) }, 'Revert…')).opened[0]?.title, 'Revert Commit c1');
  assert.equal((await menu({ row: on }, 'Merge into current branch…')).opened[0]?.title, 'Merge into current branch main');
  assert.equal((await menu({ row: on }, 'Rebase current branch on this Commit…')).opened[0]?.title, 'Rebase current branch main on c1');
  assert.equal((await menu({ row: on }, 'Reset current branch to this Commit…')).opened[0]?.title, 'Reset current branch main to this commit');
  assert.deepEqual((await menu({ row: on }, 'topic: Checkout Branch')).ran[0]?.params, { name: 'topic' });
  assert.equal((await menu({ row: on }, 'topic: Rename Branch…')).opened[0]?.title, 'Rename Branch topic');
  assert.equal((await menu({ row: on }, 'topic: Delete Branch…')).opened[0]?.title, 'Delete Branch topic');
  assert.equal((await menu({ row: on }, 'topic: Merge into current branch…')).opened[0]?.note, 'Merge topic');
  assert.equal((await menu({ row: on }, 'topic: Rebase current branch on Branch…')).opened[0]?.title, 'Rebase current branch main on topic');
  assert.equal((await menu({ row: on }, 'topic: Push Branch…')).opened[0]?.title, 'Push Branch topic');
  assert.deepEqual((await menu({ row: on }, 'topic: Unselect in Branches Dropdown')).picked, [['topic', false]]);
  assert.deepEqual((await menu({ row: on }, 'topic: Copy Branch Name to Clipboard')).copied, ['topic']);
});

test('the entries of a remote branch and of a tag do what they say', async () => {
  const on = row({ refs: REFS });
  assert.equal((await menu({ row: on }, 'origin/topic: Checkout Branch…')).opened[0]?.title, 'Checkout Branch origin/topic');
  assert.equal((await menu({ row: on }, 'origin/topic: Delete Remote Branch…')).ran[0]?.actionId, 'deleteRemoteBranch');
  assert.equal((await menu({ row: on }, 'origin/topic: Fetch into local branch…')).opened[0]?.title, 'Fetch into Local Branch topic');
  assert.equal((await menu({ row: on }, 'origin/topic: Merge into current branch…')).opened[0]?.note, 'Merge origin/topic');
  assert.equal((await menu({ row: on }, 'origin/topic: Pull into current branch…')).opened[0]?.title, 'Pull into current branch main');
  assert.deepEqual((await menu({ row: on }, 'origin/topic: Select in Branches Dropdown')).picked, [['origin/topic', true]]);
  assert.deepEqual((await menu({ row: on }, 'origin/topic: Copy Branch Name to Clipboard')).copied, ['topic']);
  assert.equal((await menu({ row: on }, 'Tag v1.0: Delete Tag…')).opened[0]?.title, 'Delete Tag');
  assert.equal((await menu({ row: on, facts: facts({ remotes: [], remoteList: [] }) }, 'Tag v1.0: Delete Tag…')).ran[0]?.actionId, 'deleteTag');
  assert.equal((await menu({ row: on }, 'Tag v1.0: Push Tag…')).opened[0]?.title, 'Push Tag v1.0');
  assert.deepEqual((await menu({ row: on }, 'Tag v1.0: Copy Tag Name to Clipboard')).copied, ['v1.0']);
});

test('a commit offers its impact, its texts, its terminal and its branch', async () => {
  const rows = [row({ refs: { heads: ['topic'], remotes: [], tags: [] } })];
  const on = { facts: facts({ rows }) };
  assert.deepEqual((await menu(on, 'Impact of the changes since this Commit')).copied, ['since c1']);
  assert.deepEqual((await menu(on, 'Copy Commit Hash to Clipboard')).copied, ['c1']);
  assert.deepEqual((await menu(on, 'Copy Commit Subject to Clipboard')).copied, ['Fix #7']);
  assert.deepEqual((await menu(on, 'Copy Branch Name to Clipboard')).copied, ['topic']);
  assert.deepEqual((await menu(on, 'Open a Terminal for this Repository')).copied, ['terminal']);
  const none = await menu({}, '', { missing: ['get-knowledge-status', 'create-git-graph-archive'] });
  for (const title of ['Impact of the changes since this Commit', 'Copy Branch Name to Clipboard', 'Create Archive']) assert.ok(!none.titles.includes(title), title);
});

test('an issue of the subject is opened from the menu, and a branch gives its issue and pull request', async () => {
  const config = { issueLinking: { regex: '(\\d+)', url: 'https://example.com/$1' }, pullRequestProvider: { kind: 'github' } };
  const own = facts({ config });
  const issue = await menu({ facts: own }, 'View Issue 7');
  assert.equal(issue.opened[0]?.link, 'https://example.com/7');
  const on = row({ refs: { heads: ['fix-12'], remotes: [], tags: [] } });
  assert.equal((await menu({ row: on, facts: own }, 'fix-12: View Issue')).opened[0]?.link, 'https://example.com/12');
  assert.equal((await menu({ row: on, facts: own }, 'fix-12: Pull Request Address…')).opened[0]?.link, 'https://github.com/me/app/compare/main...fix-12?expand=1');
  // The form of the terminal's own view, with the branch and its repository's remote.
  const asked = await menu({ row: on, facts: own }, 'fix-12: Create Pull Request…');
  assert.deepEqual(asked.forged, [{ service: 'github', viewId: 'github.pulls', focusOn: { new: '1', head: 'fix-12', remote: 'origin' } }]);
  // A setting with no form here, and Mercurial, give the address alone.
  const bitbucket = facts({ config: { pullRequestProvider: { kind: 'bitbucket' } } });
  assert.match((await menu({ row: on, facts: bitbucket }, 'fix-12: Create Pull Request…')).opened[0]?.link ?? '', /bitbucket\.org/);
  assert.match((await menu({ row: on, facts: facts({ config, hg: true }) }, 'fix-12: Create Pull Request…')).opened[0]?.link ?? '', /github\.com/);
  // Detached, the destination is main.
  assert.match((await menu({ row: on, facts: facts({ config, head: { branch: null, head: 'x' } }) }, 'fix-12: Pull Request Address…')).opened[0]?.link ?? '', /compare\/main\.\.\.fix-12/);
  // A repository's file may hold anything where the provider goes.
  const unread: RepoConfig = {};
  Reflect.set(unread, 'pullRequestProvider', 'github');
  assert.ok(!(await menu({ row: on, facts: facts({ config: unread }) })).titles.includes('fix-12: Create Pull Request…'));
});

test('a commit with one child that is no merge can be dropped', async () => {
  const child = row({ hash: 'c2', sha: 'c2', parents: ['c1'] });
  const own = facts({ rows: [child] });
  const dropped = await menu({ facts: own }, 'Drop…');
  assert.equal(dropped.ran[0]?.actionId, 'dropCommit');
  assert.ok(!(await menu({ facts: facts({ rows: [row({ hash: 'c2', sha: 'c2', parents: ['c1', 'x'] })] }) })).titles.includes('Drop…'));
});

test('a checkout accepted for the session runs at once', async () => {
  const repository = 'accepted\n/work/app';
  const first = await menu({ repository }, 'Checkout…');
  const dialog = first.opened[0];
  assert.ok(dialog);
  await dialog.submit({ always: true }, { run: () => Promise.resolve(''), confirm: () => Promise.resolve(true), moved: () => Promise.resolve(''), copy: () => undefined });
  assert.equal(alwaysAccepts(repository), true);
  assert.equal((await menu({ repository }, 'Checkout…')).ran[0]?.actionId, 'checkoutCommit');
});

test('the refs of a row with none, of a repository that tells none', async () => {
  const bare = row();
  delete bare.refs;
  const { titles } = await menu({ row: bare, facts: facts({ refs: null }) });
  assert.ok(titles.includes('Create Archive'));
  assert.ok(!(await menu({ row: row({ refs: REFS }), facts: facts({ refs: undefined }) })).titles.includes('origin/topic: Fetch into local branch…'));
  // A tag of an unknown kind offers its details.
  assert.ok((await menu({ row: row({ refs: REFS }), facts: facts({ refs: null }) })).titles.includes('Tag v1.0: View Details'));
});

test('the menu of the uncommitted changes', async () => {
  const own = row({ kind: 'uncommitted', hash: '#uncommitted', sha: '#uncommitted', shortHash: '', subject: 'Uncommitted Changes (1)' });
  const { titles } = await menu({ row: own, facts: facts({ untracked: true }) });
  assert.deepEqual(titles, ['Select for Compare', 'Stash uncommitted changes…', 'Reset uncommitted changes…', 'Clean untracked files…', 'Impact of the uncommitted changes', 'Open in Changes', 'Open a Terminal for this Repository']);
  assert.equal((await menu({ row: own }, 'Stash uncommitted changes…')).opened[0]?.title, 'Stash uncommitted changes');
  assert.equal((await menu({ row: own }, 'Reset uncommitted changes…')).opened[0]?.title, 'Reset uncommitted changes');
  assert.equal((await menu({ row: own, facts: facts({ untracked: true }) }, 'Clean untracked files…')).opened[0]?.title, 'Clean untracked files');
  assert.deepEqual((await menu({ row: own }, 'Impact of the uncommitted changes')).copied, ['uncommitted ']);
  assert.deepEqual((await menu({ row: own }, 'Open in Changes')).copied, ['changes']);
  assert.ok(!(await menu({ row: own }, '', { missing: ['get-knowledge-status'] })).titles.includes('Impact of the uncommitted changes'));
});

test('in Mercurial a revert is a backout, asked in its words', async () => {
  const seen = await menu({ facts: facts({ hg: true }) }, 'Backout…');
  assert.equal(seen.ran[0]?.question?.title, 'Backout Commit c1');
  assert.equal(seen.ran[0].label, 'Backout');
  assert.equal(wordedDialog(true, linkDialog('Cherry Pick Commit c1', 'u')).title, 'Graft Commit c1');
  assert.equal(wordedDialog(false, linkDialog('Revert', 'u')).title, 'Revert');
});

test('Mercurial offers no impact: Node Knowledge compares with Git alone', async () => {
  const own = row({ kind: 'uncommitted', hash: '#uncommitted', sha: '#uncommitted', shortHash: '', subject: 'Uncommitted Changes (1)' });
  assert.ok(!(await menu({ row: own, facts: facts({ hg: true }) })).titles.includes('Impact of the uncommitted changes'));
  assert.ok(!(await menu({ facts: facts({ hg: true }) })).titles.includes('Impact of the changes since this Commit'));
});

test('Add Tag opens where the repository tells no ref', async () => {
  assert.equal((await menu({ facts: facts({ refs: null }) }, 'Add Tag…')).opened[0]?.title, 'Add tag to commit c1');
});

test('the menu of a stash, in Mercurial too', async () => {
  const own = row({ kind: 'stash', stashIndex: 1, subject: 'wip' });
  assert.equal((await menu({ row: own }, 'Apply Stash…')).opened[0]?.title, 'Apply Stash "wip"');
  assert.equal((await menu({ row: own }, 'Pop Stash…')).opened[0]?.title, 'Pop Stash "wip"');
  assert.equal((await menu({ row: own }, 'Create Branch from Stash…')).opened[0]?.title, 'Create Branch from Stash');
  const drop = await menu({ row: own }, 'Drop Stash…');
  assert.deepEqual(drop.ran[0]?.params, { stashRef: 'stash@{1}', stashHash: 'c1' });
  assert.equal(drop.ran[0].question?.text, 'Drop stash "wip"? This cannot be undone.');
  assert.deepEqual((await menu({ row: own }, 'Copy Stash Name to Clipboard')).copied, ['wip']);
  assert.deepEqual((await menu({ row: own }, 'Copy Stash Hash to Clipboard')).copied, ['c1']);
  const hg = await menu({ row: row({ kind: 'stash', stashIndex: 0, stashRef: 'shelf', subject: 'wip' }), facts: facts({ hg: true }) });
  assert.ok(hg.titles.includes('Unshelve and Keep…'));
  assert.ok(hg.titles.includes('Delete Shelve…'));
  assert.deepEqual((await menu({ row: row({ kind: 'stash', stashIndex: null }) })).titles, ['Select for Compare', 'Open a Terminal for this Repository']);
});

test('the other commit ticked is offered to compare with, and the ticked one to be unticked', async () => {
  const other = row({ hash: 'c0', sha: 'c0', shortHash: 'c0' });
  const compared: RepoRow[][] = [];
  const compare = (rows: readonly RepoRow[]): void => {
    compared.push([...rows]);
  };
  const seen = await menu({ base: other, ticked: true, compare }, 'Compare with c0');
  assert.ok(seen.titles.includes('Unselect for Compare'));
  assert.equal(compared[0]?.length, 2);
});
