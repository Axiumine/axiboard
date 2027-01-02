// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms of the Git Graph's actions: what each one asks, and what it runs once it is filled.
const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultsFor, eachInTurn, FORM_DEFAULTS, isOn, listIn, nameIn, startValues, textIn } = require('../shared/src/git-graph-form.ts');
const forms = require('../shared/src/git-graph-forms.ts');
const refs = require('../shared/src/git-graph-ref-forms.ts');
const tree = require('../shared/src/git-graph-tree-forms.ts');
const { refNameError, substituteSpaces, suggestNextTagName } = require('../shared/src/git-ref-name.ts');
const { hgWords } = require('../shared/src/hg-words.ts');

/** An app that runs a form: `answers` by action, in turn, and the yes or no to each question. */
function app(answers = {}, yes = true) {
  const ran = [];
  const asked = [];
  const run = async (actionId, params) => {
    ran.push([actionId, params]);
    return answers[actionId]?.shift() ?? { ok: true };
  };
  const confirm = async (text) => {
    asked.push(text);
    return yes;
  };
  return { ran, asked, io: { run, runEach: eachInTurn(run), confirm } };
}

const filled = (form, values = {}) => ({ ...startValues(form), ...values });
const send = (form, values, { io }) => form.run(filled(form, values), io);
const actionsOf = ({ ran }) => ran.map(([actionId]) => actionId);

test('a name is asked as git takes it, before anything runs', () => {
  const form = refs.renameBranchForm({ oldName: 'old' });
  assert.equal(startValues(form).name, 'old');
  assert.equal(form.check(filled(form, { name: '  ' })), 'Name is required.');
  assert.match(form.check(filled(form, { name: 'a b' })), /cannot contain a space/);
  assert.equal(form.check(filled(form, { name: ' fine ' })), null);
  for (const made of [forms.createBranchForm({}), forms.addTagForm({ remotes: [] }), refs.checkoutRemoteBranchForm({}), tree.stashBranchForm({}), refs.fetchIntoLocalBranchForm({ asksName: true })]) assert.equal(made.check({ name: '' }), 'Name is required.');
  assert.equal(refs.fetchIntoLocalBranchForm({}).check, undefined);
});

test('a branch or a tag whose name is taken is replaced after a yes, and left alone without one', async () => {
  const taken = { error: 'fatal: already exists' };
  const replaced = app({ createBranch: [taken] });
  assert.deepEqual(await send(forms.createBranchForm({ commit: 'c' }), { name: 'x', checkout: true }, replaced), { ok: true });
  assert.deepEqual(actionsOf(replaced), ['createBranch', 'deleteBranch', 'createBranch']);
  assert.deepEqual(replaced.ran[2][1], { name: 'x', commit: 'c', checkOut: true });
  assert.deepEqual(replaced.asked, ['A branch named "x" already exists. Replace it?']);
  const kept = app({ addTag: [taken] }, false);
  assert.deepEqual(await send(forms.addTagForm({ commit: 'c', remotes: [] }), { name: 'v1' }, kept), taken);
  assert.deepEqual(actionsOf(kept), ['addTag']);
  const stuck = app({ addTag: [taken], deleteTag: [{ error: 'locked' }] });
  assert.deepEqual(await send(forms.addTagForm({ commit: 'c', remotes: [] }), { name: 'v1' }, stuck), { error: 'locked' });
});

test('an annotated tag takes a message, and is pushed where it is asked; a push that failed is tried again alone', async () => {
  const form = forms.addTagForm({ commit: 'c', short: 'c1', remotes: ['origin', 'fork'] });
  const [, , message, , remotes] = form.fields;
  assert.equal(message.enabled({ type: 'annotated' }), true);
  assert.equal(message.enabled({ type: 'lightweight' }), false);
  assert.equal(remotes.shown({ push: true }), true);
  assert.equal(remotes.shown({ push: false }), false);
  const phone = app({ pushTag: [{ ok: true }, { error: 'denied' }] });
  const values = { name: 'v1', type: 'annotated', message: 'One', push: true };
  assert.deepEqual(await send(form, values, phone), { error: 'The tag v1 was created, but pushing it failed:\ndenied' });
  assert.deepEqual(phone.ran[0], ['addTag', { name: 'v1', commit: 'c', type: 'annotated', message: 'One' }]);
  assert.deepEqual(await send(form, { ...values, remotes: ['fork'] }, phone), { ok: true });
  assert.deepEqual(phone.ran.slice(3), [['pushTag', { tagName: 'v1', remotes: ['fork'] }]]);
  // One remote is not asked, and no remote chosen pushes nothing.
  const alone = app();
  await send(forms.addTagForm({ commit: 'c', remotes: ['origin'] }), { name: 'v2', push: true }, alone);
  assert.deepEqual(actionsOf(alone), ['addTag', 'pushTag']);
  const none = app();
  await send(forms.addTagForm({ commit: 'c', remotes: ['origin', 'fork'] }), { name: 'v2', push: true, remotes: [] }, none);
  assert.deepEqual(actionsOf(none), ['addTag']);
});

test('cherry-pick and revert say which parent of a merge, and only of a merge', async () => {
  const phone = app();
  await send(forms.cherryPickForm({ commit: 'c', parents: ['a'.repeat(40), null], given: { recordOrigin: true } }), { parent: '2', nocommit: true }, phone);
  await send(forms.cherryPickForm({ commit: 'c', parents: ['a'] }), {}, phone);
  await send(forms.revertForm({ commit: 'c', parents: ['a', 'b'] }), {}, phone);
  await send(forms.revertForm({ commit: 'c' }), {}, phone);
  assert.deepEqual(
    phone.ran.map(([, params]) => params),
    [
      { commit: 'c', noCommit: true, recordOrigin: true, parent: 2 },
      { commit: 'c', noCommit: false, recordOrigin: false, parent: undefined },
      { commit: 'c', parent: 1 },
      { commit: 'c', parent: undefined },
    ],
  );
  assert.deepEqual(forms.cherryPickForm({ parents: ['a'.repeat(40), null] }).fields[0].options, [
    { value: '1', label: '1. aaaaaaaa' },
    { value: '2', label: '2. ' },
  ]);
  assert.equal(forms.revertForm({}).hint, 'Reverts this commit on top of the current branch.');
  assert.equal(forms.revertForm({ parents: ['a', 'b'] }).hint, undefined);
});

test('a merge and a pull take their options, the message of a squash only once it is ticked', async () => {
  const phone = app();
  const merge = forms.mergeForm({ into: 'main', ref: 'f', refType: 'branch' });
  const format = merge.fields.find((field) => field.id === 'squashformat');
  assert.equal(format.shown({ squash: true }), true);
  assert.equal(format.shown({}), false);
  await send(merge, { squash: true, squashformat: 'git-squash-msg' }, phone);
  await send(forms.pullBranchForm({ into: 'main', remote: 'origin', shortName: 'f' }), { noff: true }, phone);
  assert.deepEqual(phone.ran, [
    ['merge', { ref: 'f', refType: 'branch', remote: undefined, noFastForward: true, squash: true, noCommit: false, squashMessageFormat: 'git-squash-msg' }],
    ['pullBranch', { remote: 'origin', shortName: 'f', noFastForward: true, squash: false, squashMessageFormat: 'default' }],
  ]);
  assert.equal(forms.mergeForm({}).title, 'Merge into current branch');
});

test('a rebase is run by git, or in a terminal when it is interactive', async () => {
  const phone = app({ rebaseInteractive: [{ command: 'git rebase -i x' }] });
  const form = forms.rebaseForm({ ref: 'x', refType: 'branch', interactive: true });
  assert.equal(form.title, 'Rebase current branch on x');
  assert.equal(forms.rebaseForm({ interactive: false }).title, 'Rebase current branch on ');
  await send(form, { ignoredate: false }, phone);
  assert.deepEqual(await send(form, { interactive: true }, phone), { command: 'git rebase -i x' });
  assert.deepEqual(phone.ran, [
    ['rebase', { upstream: 'x', refType: 'branch', remote: undefined, ignoreDate: false }],
    ['rebaseInteractive', { upstream: 'x', refType: 'branch', remote: undefined }],
  ]);
});

test('what throws work away asks once more, and a no runs nothing', async () => {
  const hard = { mode: 'hard' };
  const cases = [
    [forms.resetToCommitForm({ commit: 'c', into: 'main' }), hard, 'This discards all uncommitted and committed changes since this point. Continue?', 'resetToCommit'],
    [tree.resetUncommittedForm({}), hard, 'This discards all uncommitted changes. Continue?', 'resetUncommitted'],
    [tree.cleanUntrackedForm({}), { dirs: true }, 'This permanently deletes untracked files. Continue?', 'cleanUntracked'],
  ];
  for (const [form, values, question, actionId] of cases) {
    const no = app({}, false);
    assert.equal(await send(form, values, no), null);
    assert.deepEqual([no.asked, no.ran], [[question], []]);
    const yes = app();
    assert.deepEqual(await send(form, values, yes), { ok: true });
    assert.deepEqual(actionsOf(yes), [actionId]);
  }
  const soft = app();
  await send(forms.resetToCommitForm({ commit: 'c' }), { mode: 'soft' }, soft);
  await send(tree.resetUncommittedForm({}), {}, soft);
  assert.deepEqual(soft.asked, []);
  assert.deepEqual(soft.ran, [
    ['resetToCommit', { commit: 'c', mode: 'soft' }],
    ['resetUncommitted', { mode: 'mixed' }],
  ]);
});

test('what only needs a yes says what happens, and has no field', async () => {
  const phone = app();
  const all = [
    [forms.dropCommitForm({ commit: 'c', short: 'c1' }), 'Are you sure you want to drop commit c1? This cannot be undone.', ['dropCommit', { commit: 'c' }]],
    [forms.dropCommitForm({ commit: 'c' }), 'Are you sure you want to drop commit ? This cannot be undone.', ['dropCommit', { commit: 'c' }]],
    [forms.resetFileForm({ commit: 'c', short: 'c1', path: 'a.ts' }), 'Reset "a.ts" in the working tree to its content at c1? Uncommitted changes to this file will be lost.', ['resetFileToRevision', { commit: 'c', relPath: 'a.ts' }]],
    [forms.resetFileForm({ commit: 'c' }), 'Reset "" in the working tree to its content at c? Uncommitted changes to this file will be lost.', ['resetFileToRevision', { commit: 'c', relPath: undefined }]],
    [forms.resetFileForm({}), 'Reset "" in the working tree to its content at ? Uncommitted changes to this file will be lost.', ['resetFileToRevision', { commit: undefined, relPath: undefined }]],
    [refs.deleteRemoteBranchForm({ remote: 'origin', shortName: 'f' }), 'Delete branch f on remote origin?', ['deleteRemoteBranch', { remote: 'origin', shortName: 'f' }]],
    [refs.deleteRemoteBranchForm({}), 'Delete branch  on remote ?', ['deleteRemoteBranch', { remote: undefined, shortName: undefined }]],
    [tree.dropStashForm({ stashRef: 's' }), 'Drop stash? This cannot be undone.', ['stashDrop', { stashRef: 's' }]],
  ];
  for (const [form, warning] of all) {
    assert.deepEqual([form.warning, form.danger, form.fields.length], [warning, true, 0]);
    await send(form, {}, phone);
  }
  assert.deepEqual(
    phone.ran,
    all.map(([, , ran]) => ran),
  );
  await send(forms.checkoutCommitForm({ commit: 'c' }), {}, phone);
  assert.deepEqual(phone.ran.at(-1), ['checkoutCommit', { commit: 'c' }]);
});

test('a branch that is not merged is deleted by force after a yes', async () => {
  const refusal = { error: 'The branch is not fully merged' };
  const form = refs.deleteBranchForm({ name: 'old', remotes: ['origin'] });
  const yes = app({ deleteBranch: [refusal] });
  assert.deepEqual(await send(form, { alsoremote: true, remotes: ['origin'] }, yes), { ok: true });
  assert.deepEqual(
    yes.ran.map(([, params]) => params),
    [
      { name: 'old', forceDelete: false, deleteOnRemotes: ['origin'] },
      { name: 'old', forceDelete: true, deleteOnRemotes: ['origin'] },
    ],
  );
  assert.deepEqual(yes.asked, ['Branch "old" is not fully merged. Force delete anyway?']);
  assert.deepEqual(await send(form, {}, app({ deleteBranch: [refusal] }, false)), refusal);
  assert.deepEqual(await send(form, { force: true }, app({ deleteBranch: [refusal] })), refusal);
  assert.deepEqual(await send(form, {}, app({ deleteBranch: [{ error: 'locked' }] })), { error: 'locked' });
  // Remotes picked without the box are left alone.
  const local = app();
  await send(refs.deleteTagForm({ name: 'v1', remotes: ['origin'] }), { remotes: ['origin'] }, local);
  assert.deepEqual(local.ran, [['deleteTag', { name: 'v1', deleteOnRemotes: [] }]]);
  assert.deepEqual(refs.deleteTagForm({ remotes: [] }).fields, []);
});

test('a push goes to every remote chosen, one at least, and says each failure', async () => {
  const form = refs.pushBranchForm({ name: 'f', remotes: ['a', 'b', 'c'], to: 'a' });
  assert.equal(form.check(filled(form, { remotes: [] })), 'Select at least one remote.');
  assert.equal(form.check(filled(form)), null);
  const phone = app({ pushBranch: [{ ok: true }, { error: 'no b' }, { error: 'no c' }] });
  assert.deepEqual(await send(form, { remotes: ['a', 'b', 'c'] }, phone), { error: 'no b\nno c', ok: true });
  assert.deepEqual(phone.ran[1][1], { remotes: ['b'], branch: 'f', setUpstream: true, force: 'none' });
  // One that replaces the remote's branch asks first, on the desktop as elsewhere.
  const desktop = app();
  await send(form, { force: 'force' }, desktop);
  assert.match(desktop.asked.join(), /^This replaces the branch on the remote with yours/);
  assert.deepEqual([desktop.asked.length, desktop.ran[0][1].force], [1, 'force']);
  const tag = refs.pushTagForm({ name: 'v1', remotes: [] });
  assert.deepEqual(startValues(tag), { remotes: [] });
  const both = app();
  await send(tag, { remotes: ['a', 'b'] }, both);
  assert.deepEqual(both.ran, [
    ['pushTag', { tagName: 'v1', remotes: ['a'] }],
    ['pushTag', { tagName: 'v1', remotes: ['b'] }],
  ]);
});

test('a push that replaces nothing asks nothing, and a form of no branch names none', async () => {
  const phone = app();
  await send(refs.pushBranchForm({ name: 'f', remotes: ['a'], to: 'a' }), {}, phone);
  assert.deepEqual([phone.asked, actionsOf(phone)], [[], ['pushBranch']]);
  const none = [refs.renameBranchForm({}), refs.deleteBranchForm({ remotes: [] }), refs.pushBranchForm({ remotes: ['a'] }), refs.pushTagForm({ remotes: ['a'] })];
  assert.deepEqual(
    none.map((form) => form.title),
    ['Rename Branch ', 'Delete Branch ', 'Push Branch ', 'Push Tag '],
  );
  assert.deepEqual([startValues(none[0]).name, startValues(none[2]).remotes], ['', []]);
});

test('a branch is renamed, checked out from a remote and fetched under the name written', async () => {
  const phone = app();
  await send(refs.renameBranchForm({ oldName: 'a', spaces: 'underscore' }), { name: 'b c' }, phone);
  await send(refs.checkoutRemoteBranchForm({ remote: 'origin', shortName: 'f' }), { name: 'mine' }, phone);
  await send(refs.fetchIntoLocalBranchForm({ remote: 'origin', shortName: 'f', localName: 'f' }), { force: true }, phone);
  await send(refs.fetchIntoLocalBranchForm({ remote: 'origin', shortName: 'f', localName: 'f', asksName: true }), { name: 'other' }, phone);
  await send(refs.fetchIntoLocalBranchForm({ asksName: true }), { name: 'x' }, phone);
  assert.deepEqual(phone.ran, [
    ['renameBranch', { oldName: 'a', newName: 'b_c' }],
    ['checkoutRemoteBranch', { remote: 'origin', shortName: 'f', name: 'mine' }],
    ['fetchIntoLocalBranch', { remote: 'origin', shortName: 'f', localName: 'f', forceFetch: true }],
    ['fetchIntoLocalBranch', { remote: 'origin', shortName: 'f', localName: 'other', forceFetch: false }],
    ['fetchIntoLocalBranch', { remote: undefined, shortName: undefined, localName: 'x', forceFetch: false }],
  ]);
});

test('a stash is made with its message, and put back with its index or as a branch', async () => {
  const phone = app();
  await send(tree.stashPushForm({}), { message: ' wip ' }, phone);
  await send(tree.restoreStashForm(false, { stashRef: 's', hash: 'h', label: 'wip' }), { index: true }, phone);
  await send(tree.restoreStashForm(true, { stashRef: 's' }), {}, phone);
  await send(tree.stashBranchForm({ stashRef: 's', hash: 'h' }), { name: 'b' }, phone);
  assert.deepEqual(phone.ran, [
    ['stashPush', { message: 'wip', includeUntracked: true }],
    ['stashApply', { stashRef: 's', stashHash: 'h', reinstateIndex: true }],
    ['stashPop', { stashRef: 's', reinstateIndex: false }],
    ['stashCreateBranch', { name: 'b', stashRef: 's', stashHash: 'h' }],
  ]);
});

test('a value of another kind reads as nothing written', () => {
  assert.deepEqual([textIn({ a: true }, 'a'), isOn({ a: 'true' }, 'a'), listIn({ a: 'x' }, 'a'), textIn({}, 'a')], ['', false, [], '']);
});

test('the names of references, and the next one of a tag', () => {
  assert.equal(substituteSpaces('a b c', 'hyphen'), 'a-b-c');
  assert.equal(substituteSpaces('a b', 'none'), 'a b');
  for (const bad of ['a\u0001b', 'a..b', 'a//b', 'a~b', '/a', 'a/', '-a', 'a.', 'a.lock', '@', 'a@{b']) assert.notEqual(refNameError(bad), null, bad);
  assert.equal(refNameError('feature/x'), null);
  assert.equal(suggestNextTagName(['v1.9', null, 'v2.0', 'none', 'v3\nx']), 'v3.0');
  assert.equal(suggestNextTagName(undefined), '');
});

test('the words of Mercurial, at the start of a label', () => {
  assert.equal(hgWords('Stash uncommitted changes'), 'Shelve uncommitted changes');
  assert.equal(hgWords('Merge Revert-me into main'), 'Merge Revert-me into main');
});

test("with no preference of the user's, a dialog starts from the defaults, and a name keeps its spaces", () => {
  assert.deepEqual(defaultsFor('merge'), FORM_DEFAULTS.merge);
  assert.deepEqual(defaultsFor('merge', { noCommit: true }), { ...FORM_DEFAULTS.merge, noCommit: true });
  assert.equal(nameIn({ name: ' a b ' }, 'name', undefined), 'a b');
  // What cannot be taken back is never on by itself.
  assert.deepEqual([FORM_DEFAULTS.resetCurrentBranchToCommit.mode, FORM_DEFAULTS.pushBranch.force, FORM_DEFAULTS.addTag.pushToRemote], ['mixed', 'none', false]);
});
