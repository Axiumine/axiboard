// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to a merge request, its notes and its threads, with dialogs that answer from a script.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MergeRequestHead, MrApprovals } from '@axiboard/shared/remote/dto-gitlab';
import { commentMr, entryMenu, mrMenu, type MrContext } from '../../../src/views/gitlab/mr-actions';
import { mrEntries, type MrEntry } from '../../../src/views/gitlab/mr-entries';
import { harness, type Harnessed, type Said } from '../../support/forges';
import { byTitle, field, mrHead, note, person, thread } from './fixtures';

const ANSWERS = {
  'edit-gitlab-merge-request': { ok: true },
  'get-gitlab-merge-request-candidates': (_project: unknown, _folder: unknown, params: unknown) => ({ ok: true, more: false, kind: field(params, 'kind'), items: [] }),
};

function set(said: readonly Said[], head: MergeRequestHead = mrHead(), approvals: MrApprovals | null = null): { h: Harnessed; context: MrContext } {
  const h = harness(ANSWERS, said);
  return { h, context: { ...h, dialogs: byTitle(h.dialogs), head, approvals } };
}

/** "Done" of the merge options, asked before the yes. */
const DONE = '\u0000done';
const edits = (h: Harnessed): unknown[] => h.link.callsOf('edit-gitlab-merge-request').map((params) => params[2]);
const offered = (h: Harnessed): readonly string[] => h.asked[0]?.titles ?? [];

test('Merge asks first and sends what the head says; while the pipeline runs only the wait for it is offered', async () => {
  const now = set(['>Merge', DONE, true], mrHead({ squash: true }));
  await mrMenu(now.context);
  assert.ok(!offered(now.h).includes('Merge when the pipeline succeeds'));
  assert.equal(now.h.asked[1]?.title, 'Merge !7');
  assert.deepEqual(now.h.asked[1].titles, ['Done', '[x] Squash commits', '[ ] Delete the source branch']);
  assert.match(now.h.asked[2]?.text ?? '', /!7 Add the thing\nfeature → main/);
  assert.match(now.h.asked[2]?.text ?? '', /The commits are squashed into one\.$/);
  assert.deepEqual(edits(now.h), [{ kind: 'merge', iid: 7, sha: 'abc1230000000000000000000000000000000000', squash: true, removeSourceBranch: false }]);
  const later = set(['>Merge when the pipeline succeeds', 'remove', DONE, true], mrHead({ mergeability: { code: 'ci_still_running', text: '', tone: 'wait' } }));
  await mrMenu(later.context);
  assert.ok(!offered(later.h).includes('Merge'));
  assert.equal(field(edits(later.h)[0], 'whenPipelineSucceeds'), true);
  assert.equal(field(edits(later.h)[0], 'removeSourceBranch'), true);
  const left = set(['>Merge', null], mrHead({ removeSourceBranch: true }));
  await mrMenu(left.context);
  assert.deepEqual(edits(left.h), []);
});

test('a blocked merge request says why and can still be refused at the question', async () => {
  const { h, context } = set(['>Merge', DONE, false], mrHead({ mergeability: { code: 'discussions', text: 'Resolve the threads', tone: 'blocked' } }));
  await mrMenu(context);
  assert.deepEqual(edits(h), []);
});

test('a merge that cannot be done says why', async () => {
  const { h, context } = set(['>Merge'], mrHead({ draft: true }));
  await mrMenu(context);
  assert.deepEqual(h.notices, [{ text: 'It is a draft: mark it ready first.', kind: 'error' }]);
  assert.deepEqual(edits(h), []);
});

test('a closed merge request is reopened, and an open one closed, after a yes', async () => {
  const closed = set(['>Reopen merge request', true], mrHead({ state: 'closed' }));
  await mrMenu(closed.context);
  assert.ok(!offered(closed.h).includes('Merge'));
  assert.deepEqual(edits(closed.h), [{ kind: 'reopen', iid: 7 }]);
  const open = set(['>Close merge request', true]);
  await mrMenu(open.context);
  assert.deepEqual(edits(open.h), [{ kind: 'close', iid: 7 }]);
});

test('Rebase is offered where the branch is behind or GitLab asks for it, and not while one runs', async () => {
  const asks = { code: 'need_rebase', text: '', tone: 'blocked' } as const;
  for (const [head, there] of [
    [mrHead({ mergeability: asks }), true],
    [mrHead({ divergedCommits: 2 }), true],
    [mrHead({ divergedCommits: 2, rebaseInProgress: true }), false],
    [mrHead(), false],
  ] as const) {
    const menu = set([null], head);
    await mrMenu(menu.context);
    assert.equal(offered(menu.h).includes('Rebase'), there);
  }
});

test('Comment sends a text, and nothing for one that is left or blank', async () => {
  const written = set(['>Comment', 'Nice']);
  await mrMenu(written.context);
  assert.deepEqual(edits(written.h), [{ kind: 'comment', iid: 7, body: 'Nice' }]);
  for (const answer of [null, '  ']) {
    const left = set([answer]);
    await commentMr(left.context);
    assert.deepEqual(edits(left.h), []);
  }
});

test('the title is saved trimmed, unless left, unchanged or empty', async () => {
  const saved = set(['>Edit title', ' New title ']);
  await mrMenu(saved.context);
  assert.deepEqual(edits(saved.h), [{ kind: 'title', iid: 7, title: 'New title' }]);
  for (const answer of [null, 'Add the thing ']) {
    const left = set(['>Edit title', answer]);
    await mrMenu(left.context);
    assert.deepEqual(edits(left.h), []);
    assert.deepEqual(left.h.notices, []);
  }
  const empty = set(['>Edit title', '   ']);
  await mrMenu(empty.context);
  assert.deepEqual(empty.h.notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);
  assert.deepEqual(edits(empty.h), []);
});

test('the description is saved, unless left', async () => {
  const saved = set(['>Edit description', 'Why']);
  await mrMenu(saved.context);
  assert.deepEqual(edits(saved.h), [{ kind: 'description', iid: 7, description: 'Why' }]);
  const left = set(['>Edit description', null]);
  await mrMenu(left.context);
  assert.deepEqual(edits(left.h), []);
});

test('the sidebar entries read the choices, and the link is copied', async () => {
  for (const title of ['>Assignees…', '>Reviewers…', '>Labels…', '>Milestone…']) {
    const { h, context } = set([title, null]);
    await mrMenu(context);
    assert.equal(h.link.callsOf('get-gitlab-merge-request-candidates').length, 1);
    assert.deepEqual(edits(h), []);
  }
  const copying = set(['>Copy link']);
  await mrMenu(copying.context);
  assert.deepEqual(copying.h.copied, [copying.context.head.url]);
  const left = set([null]);
  await mrMenu(left.context);
  assert.deepEqual(edits(left.h), []);
});

const MINE = note({ mine: true, id: 5 });
const THEIRS = note({ id: 6, author: person(2, 'bob', 'Bob') });

function entryOfThread(over: Parameters<typeof thread>[0]): MrEntry {
  const entry = mrEntries(mrHead(), [thread({ notes: [MINE, THEIRS], ...over })])[1];
  assert.ok(entry);
  return entry;
}

test('a thread is answered and resolved, or unresolved', async () => {
  const open = set(['>Reply', 'Yes']);
  await entryMenu(open.context, entryOfThread({}));
  assert.deepEqual(offered(open.h), ['Reply', 'Resolve thread', "Edit Ann's comment", "Delete Ann's comment…", 'Comment']);
  assert.deepEqual(edits(open.h), [{ kind: 'reply', iid: 7, discussionId: 'feedbeef01', body: 'Yes' }]);
  const silent = set(['>Reply', null]);
  await entryMenu(silent.context, entryOfThread({}));
  assert.deepEqual(edits(silent.h), []);
  const resolve = set(['>Resolve thread']);
  await entryMenu(resolve.context, entryOfThread({}));
  assert.deepEqual(edits(resolve.h), [{ kind: 'resolve', iid: 7, discussionId: 'feedbeef01' }]);
  const unresolve = set(['>Unresolve thread']);
  await entryMenu(unresolve.context, entryOfThread({ resolved: true }));
  assert.deepEqual(edits(unresolve.h), [{ kind: 'unresolve', iid: 7, discussionId: 'feedbeef01' }]);
});

test("one's own comment is edited, and deleted after a yes", async () => {
  const edited = set([">Edit Ann's comment", 'Better']);
  await entryMenu(edited.context, entryOfThread({}));
  assert.equal(edited.h.asked[1]?.initial, 'A comment');
  assert.deepEqual(edits(edited.h), [{ kind: 'note-edit', iid: 7, noteId: 5, body: 'Better' }]);
  const left = set([">Edit Ann's comment", null]);
  await entryMenu(left.context, entryOfThread({}));
  assert.deepEqual(edits(left.h), []);
  const deleted = set([">Delete Ann's comment…", true]);
  await entryMenu(deleted.context, entryOfThread({}));
  assert.match(deleted.h.asked[1]?.text ?? '', /The comment by Ann is deleted/);
  assert.deepEqual(edits(deleted.h), [{ kind: 'note-delete', iid: 7, noteId: 5, confirmed: true }]);
  const kept = set([">Delete Ann's comment…", false]);
  await entryMenu(kept.context, entryOfThread({}));
  assert.deepEqual(edits(kept.h), []);
});

test('a note offers what a note can; a description, and a thread with no discussion, only a comment and their notes', async () => {
  const [description, noted] = mrEntries(mrHead(), [{ kind: 'note', id: 'n1', discussionId: 'd1', note: MINE }]);
  assert.ok(description && noted);
  const single = set([null]);
  await entryMenu(single.context, noted);
  assert.deepEqual(offered(single.h), ['Reply', "Edit Ann's comment", "Delete Ann's comment…", 'Comment']);
  const top = set(['>Comment', 'c']);
  await entryMenu(top.context, description);
  assert.deepEqual(offered(top.h), ['Comment']);
  assert.deepEqual(edits(top.h), [{ kind: 'comment', iid: 7, body: 'c' }]);
  const fixed = set([null]);
  await entryMenu(fixed.context, entryOfThread({ resolvable: false }));
  assert.ok(!offered(fixed.h).includes('Resolve thread'));
  const loose = set([null]);
  await entryMenu(loose.context, { key: 'x', row: { title: 'Loose' }, body: '', thread: thread({ notes: [] }) });
  assert.deepEqual(offered(loose.h), ['Comment']);
});

test('while a change is on its way no text is asked, as it would be dropped', async () => {
  const asked = async (said: string, act: (context: MrContext) => Promise<unknown>): Promise<number> => {
    const { h, context } = set(said ? [said] : []);
    await act({ ...context, change: { ...context.change, ready: () => false } });
    return h.asked.length;
  };
  assert.equal(await asked('', commentMr), 0);
  // The menu is asked, and nothing after it.
  assert.equal(await asked('>Edit title', mrMenu), 1);
  assert.equal(await asked('>Edit description', mrMenu), 1);
  assert.equal(await asked('>Reply', (context) => entryMenu(context, entryOfThread({}))), 1);
  assert.equal(await asked(">Edit Ann's comment", (context) => entryMenu(context, entryOfThread({}))), 1);
});

test('a note is answered in its discussion', async () => {
  const [, noted] = mrEntries(mrHead(), [{ kind: 'note', id: 'n1', discussionId: 'feedbeef01', note: MINE }]);
  assert.ok(noted);
  const answered = set(['>Reply', 'Ok']);
  await entryMenu(answered.context, noted);
  assert.deepEqual(edits(answered.h), [{ kind: 'reply', iid: 7, discussionId: 'feedbeef01', body: 'Ok' }]);
});
