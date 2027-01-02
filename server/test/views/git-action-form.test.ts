// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The forms of the Git Graph's actions as the questions of the terminal: what is asked, in which order, and what is sent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ActionForm } from '@axiboard/shared/git-graph-form';
import { addTagForm, checkoutCommitForm, dropCommitForm, mergeForm, resetToCommitForm, revertForm } from '@axiboard/shared/git-graph-forms';
import { deleteBranchForm, pushBranchForm, renameBranchForm } from '@axiboard/shared/git-graph-ref-forms';
import { cleanUntrackedForm, stashPushForm } from '@axiboard/shared/git-graph-tree-forms';
import type { Dialogs } from '../../src/ui/contract';
import { askForm } from '../../src/views/git/action-form';

type Answer = string | boolean | null;

/** Dialogs that answer in turn, each answer for the question that comes; `said` is all that was on screen. */
function answering(...answers: Answer[]): { dialogs: Dialogs; said: string[] } {
  const said: string[] = [];
  const next = (): Answer => {
    const answer = answers.shift();
    assert.notEqual(answer, undefined, `nothing answers: ${said.at(-1)}`);
    return answer ?? null;
  };
  const text = (): string | null => {
    const answer = next();
    return typeof answer === 'string' ? answer : null;
  };
  const dialogs: Dialogs = {
    confirm: (asked) => {
      said.push(`confirm ${asked.title}: ${asked.text} [${asked.yes}]${asked.danger ? '!' : ''}`);
      return Promise.resolve(next() === true);
    },
    prompt: (asked) => {
      said.push(`prompt ${asked.title}: ${asked.initial ?? ''}${asked.multiline ? ' (lines)' : ''}`);
      return Promise.resolve(text());
    },
    pick: (asked) => {
      said.push(`pick ${asked.title} (${asked.initial}): ${asked.choices.map((choice) => choice.title).join(', ')}`);
      return Promise.resolve(text());
    },
    notice: (words) => {
      said.push(`notice ${words}`);
    },
  };
  return { dialogs, said };
}

async function ask(form: ActionForm, ...answers: Answer[]): Promise<{ values: unknown; said: string[] }> {
  const { dialogs, said } = answering(...answers);
  return { values: await askForm(dialogs, form, 'abc1234 · Fix'), said };
}

test('a form with a name alone is that question, asked until the name will do', async () => {
  const form = renameBranchForm({ oldName: 'old' });
  const { values, said } = await ask(form, 'a b', 'new');
  assert.deepEqual(values, { name: 'new' });
  assert.deepEqual(said, ['prompt Rename Branch old: old', 'notice Name cannot contain a space or any of ~ ^ : ? * [ \\', 'prompt Rename Branch old: a b']);
  assert.equal((await ask(form, null)).values, null);
});

test('the options are a list: each is changed by choosing it, and the first line sends them', async () => {
  const form = mergeForm({ into: 'main', ref: 'f', refType: 'branch' });
  const { values, said } = await ask(form, 'noff', 'squash', 'squashformat', 'git-squash-msg', 'squashformat', null, 'send');
  assert.deepEqual(values, { noff: false, squash: true, nocommit: false, squashformat: 'git-squash-msg' });
  assert.equal(said[0], 'pick Merge into current branch main (send): Merge, [x] Create a new commit even if fast-forward is possible, [ ] Squash Commits, [ ] No Commit');
  assert.match(said[2] ?? '', /\(squash\): .*\[x\] Squash Commits, \[ \] No Commit, Squash Message Format: Default$/);
  assert.equal(said[3], 'pick Squash Message Format (default): Default, Git SQUASH_MSG');
  assert.match(said[4] ?? '', /Squash Message Format: Git SQUASH_MSG$/);
  assert.equal((await ask(form, null)).values, null);
});

test('a list asks the name first, takes the message of an annotated tag, and the remotes one by one', async () => {
  const form = addTagForm({ commit: 'c', short: 'c1', remotes: ['origin', 'fork'] });
  const { values, said } = await ask(form, 'v1', 'type', 'annotated', 'message', 'One', 'push', 'remotes\norigin', 'remotes\nfork', 'remotes\norigin', 'send');
  assert.deepEqual(values, { name: 'v1', type: 'annotated', message: 'One', push: true, remotes: ['origin'] });
  assert.equal(said[1], 'pick Add tag to commit c1 (send): Add Tag, Name: v1, Type: Lightweight, [ ] Push to remote');
  assert.ok(said.includes('prompt Message:  (lines)'));
  assert.equal((await ask(form, null)).values, null);
  assert.equal((await ask(form, 'v1', null)).values, null);
});

test('a default the form does not have shows as nothing chosen', async () => {
  const { said } = await ask(mergeForm({ into: 'main', given: { squashCommits: true, squashMessageFormat: 'odd' } }), null);
  assert.match(said[0] ?? '', /Squash Message Format: $/);
});

test('what cannot be sent is said, and a choice that is no longer there changes nothing', async () => {
  const { values, said } = await ask(pushBranchForm({ name: 'f', remotes: ['origin'] }), 'send', 'gone', 'remotes\norigin', 'send');
  assert.deepEqual(values, { remotes: ['origin'], upstream: true, force: 'none' });
  assert.equal(said[1], 'notice Select at least one remote.');
});

test('what cannot be undone asks for a yes, once', async () => {
  const drop = dropCommitForm({ commit: 'c', short: 'c1' });
  const dropped = await ask(drop, true);
  assert.deepEqual(dropped, { values: {}, said: ['confirm Drop Commit: Are you sure you want to drop commit c1? This cannot be undone.\n\nabc1234 · Fix [Drop]!'] });
  assert.equal((await ask(drop, false)).values, null);
  const removed = await ask(deleteBranchForm({ name: 'f', remotes: [] }), 'send', true);
  assert.equal(removed.said[1], 'confirm Delete Branch f: Delete Branch?\n\nabc1234 · Fix [Delete Branch]!');
  // These ask by themselves as they run.
  assert.equal((await ask(cleanUntrackedForm({}), 'send')).said.length, 1);
  assert.equal((await ask(resetToCommitForm({ commit: 'c' }), 'send')).said.length, 1);
});

test('a form with nothing to fill is a question', async () => {
  const revert = await ask(revertForm({ commit: 'c', short: 'c1' }), true);
  assert.deepEqual(revert.said, ['confirm Revert Commit c1: Reverts this commit on top of the current branch.\n\nabc1234 · Fix [Revert]']);
  const checkout = await ask(checkoutCommitForm({ commit: 'c', short: 'c1' }), true);
  assert.match(checkout.said[0] ?? '', /^confirm Checkout Commit c1: .*detached HEAD state/);
  assert.deepEqual((await ask(stashPushForm({}), 'message', 'wip', 'send')).values, { message: 'wip', untracked: true });
});
