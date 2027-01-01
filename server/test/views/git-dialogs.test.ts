// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The action dialogs of the History: their fields with the defaults of the settings, and what their button sends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FormValues } from '../../src/ui/form-model';
import { defaultsOf, replacing, type ActionDialog, type Acts } from '../../src/views/git/action-dialog';
import { checkoutRemoteDialog, deleteBranchDialog, fetchIntoDialog, fetchRemoteDialog, mergeDialog, pullIntoDialog, pushDialog, rebaseDialog, renameBranchDialog } from '../../src/views/git/branch-dialogs';
import { movedText } from '../../src/views/git/checkout';
import { addTagDialog, alwaysAccepts, checkoutCommitDialog, cherryPickDialog, createBranchDialog, resetDialog, revertDialog, type DialogFacts } from '../../src/views/git/commit-dialogs';
import { linkDialog } from '../../src/views/git/link-dialogs';
import { deleteTagDialog, pushTagDialog } from '../../src/views/git/tag-dialogs';
import { cleanDialog, resetUncommittedDialog, restoreStashDialog, stashBranchDialog, stashPushDialog } from '../../src/views/git/tree-dialogs';

const facts = (extra: Partial<DialogFacts> = {}, preferences: unknown = {}): DialogFacts => ({ hg: false, defaults: defaultsOf(preferences), remotes: ['origin', 'fork'], ...extra });

const COMMIT = { hash: 'abc1234def', shortHash: 'abc1234', parents: ['p1'] };
const MERGE = { ...COMMIT, parents: ['p1111111111', 'p2222222222'] };

interface Fake extends Acts {
  readonly ran: [string, unknown][];
  readonly asked: string[];
  readonly copied: string[];
}

interface Replies {
  readonly errors?: string[];
  readonly yes?: boolean;
  readonly moved?: string;
}

function acts({ errors = [], yes = true, moved = '' }: Replies = {}): Fake {
  const ran: [string, unknown][] = [];
  const asked: string[] = [];
  const copied: string[] = [];
  return {
    ran,
    asked,
    copied,
    run: (actionId, params) => {
      ran.push([actionId, params]);
      return Promise.resolve(errors.shift() ?? '');
    },
    confirm: (title, text) => {
      asked.push(`${title}: ${text}`);
      return Promise.resolve(yes);
    },
    moved: () => Promise.resolve(moved),
    copy: (text) => {
      copied.push(text);
    },
  };
}

const ids = (dialog: ActionDialog, values: FormValues = {}): string[] => dialog.fields(values).map((field) => field.id);

const value = (dialog: ActionDialog, id: string, values: FormValues = {}): unknown => dialog.fields(values).find((field) => field.id === id)?.value;

test('the defaults are the built-in ones under what the user saved', () => {
  assert.equal(defaultsOf(undefined).flag('merge', 'noFastForward'), true);
  assert.equal(defaultsOf({ dialogDefaults: { merge: { noFastForward: false } } }).flag('merge', 'noFastForward'), false);
  assert.equal(defaultsOf({}).word('nothing', 'x'), '');
  assert.equal(defaultsOf({ dialogDefaults: { referenceInputSpaceSubstitution: 'hyphen' } }).refName(' a b '), 'a-b');
  assert.equal(defaultsOf({}).refName('a b'), 'a b');
});

test('Add Tag asks a message of an annotated tag and the remotes of a pushed one', async () => {
  const dialog = addTagDialog(facts(), COMMIT, 'v3.0');
  assert.deepEqual(ids(dialog), ['name', 'type', 'push']);
  assert.equal(value(dialog, 'name'), 'v3.0');
  assert.deepEqual(ids(dialog, { type: 'annotated', push: true }), ['name', 'type', 'message', 'push', 'remote.origin', 'remote.fork']);
  assert.deepEqual(ids(addTagDialog(facts({ remotes: ['origin'] }), COMMIT, ''), { push: true }), ['name', 'type', 'push']);
  assert.deepEqual(ids(addTagDialog(facts({ remotes: [] }), COMMIT, '')), ['name', 'type']);
  const sent = acts();
  assert.equal(await dialog.submit({ name: 'v3.0', type: 'annotated', message: ' Release ', push: true, 'remote.origin': true, 'remote.fork': false }, sent), null);
  assert.deepEqual(sent.ran, [
    ['addTag', { name: 'v3.0', commit: COMMIT.hash, type: 'annotated', message: 'Release' }],
    ['pushTag', { tagName: 'v3.0', remotes: ['origin'] }],
  ]);
});

test('a tag made whose push failed is pushed again, not made again; one that exists is replaced after a yes', async () => {
  const dialog = addTagDialog(facts({ remotes: ['origin'] }), COMMIT, '');
  const sent = acts({ errors: ['', 'rejected'] });
  assert.equal(await dialog.submit({ name: 'v1', type: 'lightweight', push: true }, sent), 'The tag v1 was created, but pushing it failed:\nrejected');
  assert.equal(await dialog.submit({ name: 'v1', type: 'lightweight', push: true }, sent), null);
  assert.deepEqual(
    sent.ran.map(([id]) => id),
    ['addTag', 'pushTag', 'pushTag'],
  );
  const replaced = acts({ errors: ["Tag 'v2' already exists"] });
  assert.equal(await addTagDialog(facts(), COMMIT, '').submit({ name: 'v2', type: 'lightweight', push: false }, replaced), null);
  assert.deepEqual(
    replaced.ran.map(([id]) => id),
    ['addTag', 'deleteTag', 'addTag'],
  );
  assert.match(replaced.asked[0] ?? '', /A tag named "v2" already exists\. Replace it\?/);
  assert.equal(await addTagDialog(facts(), COMMIT, '').submit({ name: 'v 2' }, acts()), 'Name cannot contain a space or any of ~ ^ : ? * [ \\');
  assert.equal(await addTagDialog(facts(), COMMIT, '').submit({ name: 'v3', type: 'lightweight' }, acts({ errors: ['locked'] })), 'locked');
});

test('a name taken stays refused without the yes, or when it cannot be removed', async () => {
  const made = { make: () => Promise.resolve('already exists'), remove: () => Promise.resolve('cannot'), what: 'branch', name: 'x' };
  assert.equal(await replacing(acts({ yes: false }), made), 'already exists');
  assert.equal(await replacing(acts(), made), 'cannot');
});

test('Hg pushes no lightweight tag', () => {
  assert.deepEqual(ids(addTagDialog(facts({ hg: true }), COMMIT, ''), { type: 'lightweight' }), ['name', 'type']);
  assert.ok(ids(addTagDialog(facts({ hg: true }), COMMIT, ''), { type: 'annotated' }).includes('push'));
});

test('Create Branch checks out when asked, and refuses a name git would', async () => {
  const dialog = createBranchDialog(facts({}, { dialogDefaults: { createBranch: { checkOut: true } } }), COMMIT);
  assert.equal(value(dialog, 'checkOut'), true);
  const sent = acts();
  assert.equal(await dialog.submit({ name: 'topic', checkOut: true }, sent), null);
  assert.deepEqual(sent.ran, [['createBranch', { name: 'topic', commit: COMMIT.hash, checkOut: true }]]);
  assert.equal(await dialog.submit({ name: '' }, sent), 'Name is required.');
  assert.equal(await dialog.submit({ name: 'x' }, acts({ errors: ['locked'] })), 'locked');
  const replaced = acts({ errors: ["Branch 'x' already exists"] });
  assert.equal(await dialog.submit({ name: 'x' }, replaced), null);
  assert.deepEqual(replaced.ran[1], ['deleteBranch', { name: 'x', forceDelete: true }]);
});

test('a checkout git refuses stays in its dialog, and is not accepted for the session', async () => {
  const dialog = checkoutCommitDialog('refused', COMMIT);
  assert.equal(await dialog.submit({ always: true }, acts({ errors: ['local changes'] })), 'local changes');
  assert.equal(await dialog.submit({ always: false }, acts()), null);
  assert.equal(alwaysAccepts('refused'), false);
});

test('Cherry Pick and Revert of a merge ask the parent', async () => {
  const pick = cherryPickDialog(facts(), MERGE);
  assert.deepEqual(ids(pick), ['parent', 'noCommit', 'recordOrigin']);
  assert.deepEqual(ids(cherryPickDialog(facts(), COMMIT)), ['noCommit', 'recordOrigin']);
  const sent = acts();
  assert.equal(await pick.submit({ parent: '2', noCommit: true }, sent), null);
  assert.deepEqual(sent.ran, [['cherryPick', { commit: MERGE.hash, noCommit: true, recordOrigin: false, parent: 2 }]]);
  const plain = acts();
  await cherryPickDialog(facts(), COMMIT).submit({}, plain);
  assert.deepEqual(plain.ran, [['cherryPick', { commit: COMMIT.hash, noCommit: false, recordOrigin: false }]]);
  const reverted = acts();
  assert.equal(await revertDialog(MERGE).submit({ parent: '1' }, reverted), null);
  assert.deepEqual(ids(revertDialog(MERGE)), ['parent']);
  assert.equal(await revertDialog(MERGE).submit({ parent: '1' }, acts({ moved: 'moved' })), 'moved');
});

test('Reset asks again before a hard one, and stops when the branch has new commits', async () => {
  const dialog = resetDialog(facts(), COMMIT, 'main');
  assert.equal(value(dialog, 'mode'), 'mixed');
  assert.equal(dialog.title, 'Reset current branch main to this commit');
  assert.equal(resetDialog(facts(), COMMIT, null).title, 'Reset current branch to this commit');
  const no = acts({ yes: false });
  assert.equal(await dialog.submit({ mode: 'hard' }, no), '');
  assert.equal(no.ran.length, 0);
  const sent = acts();
  assert.equal(await dialog.submit({ mode: 'soft' }, sent), null);
  assert.deepEqual(sent.ran, [['resetToCommit', { commit: COMMIT.hash, mode: 'soft' }]]);
  assert.equal(await dialog.submit({ mode: 'hard' }, acts({ moved: 'new commits' })), 'new commits');
});

test('Rename and Checkout of a remote branch take a name', async () => {
  const sent = acts();
  assert.equal(await renameBranchDialog(facts(), 'old').submit({ name: 'new' }, sent), null);
  assert.equal(await checkoutRemoteDialog(facts(), 'origin', 'feat').submit({ name: 'feat' }, sent), null);
  assert.deepEqual(sent.ran, [
    ['renameBranch', { oldName: 'old', newName: 'new' }],
    ['checkoutRemoteBranch', { remote: 'origin', shortName: 'feat', name: 'feat' }],
  ]);
  assert.equal(value(renameBranchDialog(facts(), 'old'), 'name'), 'old');
  assert.match((await renameBranchDialog(facts(), 'old').submit({ name: 'a..b' }, sent)) ?? '', /\.\./);
});

test('Delete Branch deletes on the remotes ticked too, and forces after a second yes', async () => {
  const dialog = deleteBranchDialog(facts(), 'topic', ['origin']);
  assert.deepEqual(ids(dialog), ['forceDelete', 'alsoRemote']);
  assert.deepEqual(ids(dialog, { alsoRemote: true }), ['forceDelete', 'alsoRemote', 'remote.origin']);
  assert.deepEqual(ids(deleteBranchDialog(facts(), 'topic', [])), ['forceDelete']);
  const sent = acts();
  assert.equal(await dialog.submit({ alsoRemote: true, 'remote.origin': true }, sent), null);
  assert.match(sent.asked[0] ?? '', /deleted on origin too/);
  assert.deepEqual(sent.ran, [['deleteBranch', { name: 'topic', forceDelete: false, deleteOnRemotes: ['origin'] }]]);
  assert.equal(await dialog.submit({}, acts({ yes: false })), '');
  assert.equal(await dialog.submit({}, acts({ errors: ['in use'] })), 'in use');
  assert.equal(await dialog.submit({ forceDelete: true }, acts({ errors: ['not fully merged'] })), 'not fully merged');
  let asked = 0;
  const unforced: Acts = { ...acts({ errors: ['not fully merged'] }), confirm: () => Promise.resolve(++asked === 1) };
  assert.equal(await dialog.submit({}, unforced), 'not fully merged');
});

test('Push asks its remotes, upstream and force, and confirms a force', async () => {
  const dialog = pushDialog(facts(), 'main', ' (lib)');
  assert.equal(dialog.title, 'Push Branch main (lib)');
  assert.deepEqual(ids(dialog), ['remote.origin', 'remote.fork', 'setUpstream', 'force']);
  assert.equal(value(dialog, 'remote.origin'), true);
  assert.equal(value(dialog, 'remote.fork'), false);
  assert.equal(value(dialog, 'setUpstream'), true);
  assert.deepEqual(ids(pushDialog(facts({ hg: true, remotes: ['default'] }), 'main')), ['remote.default', 'force']);
  const lease = { dialogDefaults: { pushBranch: { force: 'lease' } } };
  assert.equal(value(pushDialog(facts({ hg: true }, lease), 'main'), 'force'), 'none');
  assert.equal(value(pushDialog(facts({}, lease), 'main'), 'force'), 'lease');
  const sent = acts();
  assert.equal(await dialog.submit({ 'remote.origin': true, 'remote.fork': true, setUpstream: false, force: 'none' }, sent), null);
  assert.equal(sent.ran.length, 2);
  assert.equal(sent.asked.length, 0);
  assert.equal(await dialog.submit({ force: 'none' }, sent), 'Select at least one remote.');
  const leased = acts();
  await dialog.submit({ 'remote.origin': true, force: 'lease' }, leased);
  assert.match(leased.asked[0] ?? '', /refused if the remote changed/);
  const plain = acts({ yes: false });
  assert.equal(await dialog.submit({ 'remote.origin': true, force: 'force' }, plain), '');
  assert.doesNotMatch(plain.asked[0] ?? '', /refused/);
  assert.equal(await dialog.submit({ 'remote.origin': true, force: 'none' }, acts({ errors: ['denied'] })), 'denied');
});

test('Fetch into and Fetch Remote take their options', async () => {
  const into = fetchIntoDialog(facts(), 'origin', 'topic');
  const sent = acts();
  assert.equal(await into.submit({ forceFetch: false }, sent), null);
  assert.equal(await into.submit({ forceFetch: true }, sent), null);
  assert.match(sent.asked[0] ?? '', /are lost/);
  assert.equal(await into.submit({ forceFetch: true }, acts({ yes: false })), '');
  assert.deepEqual(ids(into), ['forceFetch']);
  const remote = fetchRemoteDialog(facts({}, { dialogDefaults: { fetchRemote: { prune: true } } }), 'fork');
  assert.equal(value(remote, 'prune'), true);
  const fetched = acts();
  assert.equal(await remote.submit({ prune: true, pruneTags: true }, fetched), null);
  assert.deepEqual(fetched.ran, [['fetchRemote', { remote: 'fork', prune: true, pruneTags: true }]]);
});

test('Merge and Pull offer the squash and its message, but in Mercurial', async () => {
  const from = { ref: 'topic', refType: 'branch' as const, label: 'topic' };
  const merge = mergeDialog(facts(), from, 'main');
  assert.deepEqual(ids(merge), ['noFastForward', 'noCommit', 'squash']);
  assert.deepEqual(ids(merge, { squash: true }), ['noFastForward', 'noCommit', 'squash', 'squashMessageFormat']);
  assert.deepEqual(ids(mergeDialog(facts({ hg: true }), from, null)), ['noFastForward', 'noCommit']);
  assert.equal(mergeDialog(facts(), from, null).title, 'Merge into current branch');
  const sent = acts();
  await merge.submit({ noFastForward: true, squash: true, squashMessageFormat: 'git-squash-msg' }, sent);
  await mergeDialog(facts(), { ...from, refType: 'remote-branch', remote: 'origin' }, 'main').submit({}, sent);
  const pull = pullIntoDialog(facts(), { remote: 'origin', shortName: 'topic' }, 'main');
  assert.deepEqual(ids(pull), ['noFastForward', 'squash']);
  await pull.submit({ noFastForward: false }, sent);
  assert.deepEqual(sent.ran[0], ['merge', { ref: 'topic', refType: 'branch', noFastForward: true, noCommit: false, squash: true, squashMessageFormat: 'git-squash-msg' }]);
  assert.deepEqual(sent.ran[1], ['merge', { ref: 'topic', refType: 'remote-branch', remote: 'origin', noFastForward: false, noCommit: false, squash: false, squashMessageFormat: 'default' }]);
  assert.deepEqual(sent.ran[2], ['pullBranch', { remote: 'origin', shortName: 'topic', noFastForward: false, squash: false, squashMessageFormat: 'default' }]);
});

test('Rebase ignores the date, or opens the interactive one', async () => {
  const onto = { ref: 'abc', refType: 'hash' as const, label: 'abc' };
  const asked: unknown[] = [];
  const dialog = rebaseDialog(facts(), onto, {
    current: 'main',
    interactive: (params) => {
      asked.push(params);
      return Promise.resolve(null);
    },
  });
  assert.equal(value(dialog, 'ignoreDate'), true);
  assert.deepEqual(ids(rebaseDialog(facts({ hg: true }), onto, { current: null, interactive: () => Promise.resolve(null) })), []);
  const sent = acts();
  assert.equal(await dialog.submit({ ignoreDate: false }, sent), null);
  assert.deepEqual(sent.ran, [['rebase', { upstream: 'abc', refType: 'hash', ignoreDate: false }]]);
  assert.equal(await dialog.submit({ interactive: true }, sent), null);
  assert.deepEqual(asked, [{ upstream: 'abc', refType: 'hash' }]);
  assert.equal(await dialog.submit({}, acts({ moved: 'moved' })), 'moved');
});

test('Delete Tag and Push Tag ask the remotes', async () => {
  const deleted = deleteTagDialog(facts(), 'v1');
  assert.deepEqual(ids(deleted, { alsoRemote: true }), ['alsoRemote', 'remote.origin', 'remote.fork']);
  const sent = acts();
  assert.equal(await deleted.submit({ alsoRemote: true, 'remote.fork': true }, sent), null);
  assert.deepEqual(sent.ran, [['deleteTag', { name: 'v1', deleteOnRemotes: ['fork'] }]]);
  assert.equal(await deleted.submit({}, acts({ yes: false })), '');
  const pushed = pushTagDialog(facts(), 'v1');
  const two = acts();
  assert.equal(await pushed.submit({ 'remote.origin': true, 'remote.fork': true }, two), null);
  assert.equal(two.ran.length, 2);
  assert.equal(await pushed.submit({}, two), 'Select at least one remote.');
  assert.equal(await pushed.submit({ 'remote.origin': true }, acts({ errors: ['denied'] })), 'denied');
  assert.deepEqual(ids(pushed), ['remote.origin', 'remote.fork']);
});

test('the stash and the uncommitted changes', async () => {
  const sent = acts();
  assert.equal(await stashPushDialog(facts()).submit({ message: ' wip ', includeUntracked: true }, sent), null);
  assert.deepEqual(ids(stashPushDialog(facts())), ['message', 'includeUntracked']);
  const reset = resetUncommittedDialog(facts());
  assert.equal(value(reset, 'mode'), 'mixed');
  assert.equal(await reset.submit({ mode: 'mixed' }, sent), null);
  assert.equal(await reset.submit({ mode: 'hard' }, acts({ yes: false })), '');
  assert.equal(await reset.submit({ mode: 'hard' }, sent), null);
  const clean = cleanDialog(facts());
  assert.deepEqual(ids(clean), ['removeDirectories']);
  assert.equal(await clean.submit({ removeDirectories: true }, sent), null);
  assert.equal(await clean.submit({}, acts({ yes: false })), '');
  const stash = { stashRef: 'stash@{0}', stashHash: 'h', label: '' };
  assert.equal(restoreStashDialog(facts(), 'stashApply', stash).title, 'Apply Stash');
  assert.deepEqual(ids(restoreStashDialog(facts({ hg: true }), 'stashPop', stash)), []);
  assert.equal(await restoreStashDialog(facts(), 'stashPop', stash).submit({ reinstateIndex: true }, sent), null);
  const branch = stashBranchDialog(facts(), stash, (name) => (name ? null : 'Name is required.'));
  assert.deepEqual(ids(branch), ['name']);
  assert.equal(await branch.submit({ name: '' }, sent), 'Name is required.');
  assert.equal(await branch.submit({ name: 'b' }, sent), null);
  assert.deepEqual(
    sent.ran.map(([id]) => id),
    ['stashPush', 'resetUncommitted', 'resetUncommitted', 'cleanUntracked', 'stashPop', 'stashCreateBranch'],
  );
});

test('a link is copied', async () => {
  const dialog = linkDialog('View Issue', 'https://example.com/1');
  const sent = acts();
  assert.equal(await dialog.submit({}, sent), null);
  assert.deepEqual(sent.copied, ['https://example.com/1']);
  assert.deepEqual(ids(dialog), []);
});

test('what changed of the checkout since a dialog opened', () => {
  const seen = { branch: 'main', head: 'a' };
  assert.equal(movedText(seen, { branch: 'main', head: 'b' }, false), '');
  assert.match(movedText(seen, { branch: 'main', head: 'b' }, true), /another commit/);
  assert.match(movedText(seen, { branch: 'other', head: 'a' }, false), /now 'other'/);
  assert.match(movedText(seen, { branch: null, head: 'a' }, false), /now detached/);
  assert.match(movedText({ branch: null, head: 'a' }, { branch: null, head: 'b' }, false), /another commit/);
  assert.equal(movedText(seen, seen, true), '');
});
