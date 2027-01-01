// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to an issue (src/views/forges/issue-edits.ts), with dialogs that answer from a script.
import type { IssueChange } from '@axiboard/shared/issues-model';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeIssueState, changeSide, commentAnd, commentOn, editText, retitle, runAction, type IssueContext } from '../../../src/views/forges/issue-edits';
import type { IssueAction, IssueService } from '../../../src/views/forges/issue-service';
import { harness, type Said, whileSending } from '../../support/forges';
import { fakeService, issueRead, side } from './issue-fixtures';

const DONE = '\u0000done';

const CLOSE: IssueChange = { confirm: 'Close', title: 'Close issue', text: 'It is closed.', destructive: true, params: { kind: 'close' } };

function setup(said: readonly Said[] = [], given: Partial<IssueService> = {}) {
  const harnessed = harness({}, said);
  const fake = fakeService(given);
  const context: IssueContext = { link: harnessed.link, dialogs: harnessed.dialogs, change: harnessed.change, ref: harnessed.ref, service: fake.service };
  return { ...harnessed, ...fake, context };
}

test('a comment is written and sent, and a quote starts it', async () => {
  const { context, edits, sent, asked } = setup(['Hello', '> a\n\nyes']);
  await commentOn(context, issueRead());
  assert.equal(asked[0]?.title, 'Comment on #7');
  assert.deepEqual(edits, [{ kind: 'comment', body: 'Hello' }]);
  assert.equal(sent[0]?.done, 'Comment added.');
  assert.equal(sent[0].failed, 'GitHub did not do it.');
  await commentOn(context, issueRead({ locked: 'Locked to collaborators.' }), '> a\n\n');
  assert.deepEqual([asked[1]?.initial, asked[1]?.text], ['> a\n\n', 'Locked to collaborators.']);
});

test('an issue that takes no comment says why, and an empty comment is not sent', async () => {
  const locked = setup();
  await commentOn(locked.context, issueRead({ comment: null, locked: 'This discussion is locked.' }));
  await commentOn(locked.context, issueRead({ comment: null }));
  assert.deepEqual(locked.notices, [
    { text: 'This discussion is locked.', kind: 'error' },
    { text: 'Sign in to GitHub to comment.', kind: 'error' },
  ]);
  const empty = setup([null, '  ']);
  await commentOn(empty.context, issueRead());
  await commentOn(empty.context, issueRead());
  assert.deepEqual(empty.edits, []);
});

test('a comment with a change of state sends the comment first', async () => {
  const comment = (body: string) => ({ kind: 'comment', body });
  const done = setup(['Fixed', null]);
  await commentAnd(done.context, comment, CLOSE);
  await commentAnd(done.context, comment, CLOSE);
  assert.deepEqual(done.edits, [{ kind: 'comment', body: 'Fixed' }, { kind: 'close' }]);
  assert.equal(done.asked[0]?.title, 'Close issue with a comment');
  const refused = setup(['Fixed'], { edit: () => Promise.resolve({ error: 'No.' }) });
  await commentAnd(refused.context, comment, CLOSE);
  assert.equal(refused.sent.length, 1);
});

test('a text written anew is sent when it changed, an empty one too', async () => {
  const change = (body: string) => ({ kind: 'body', body });
  const { context, edits, asked } = setup(['', 'Old', null]);
  await editText(context, 'description', 'Old', change);
  await editText(context, 'description', 'Old', change);
  await editText(context, 'description', 'Old', change);
  assert.deepEqual(edits, [{ kind: 'body', body: '' }]);
  assert.deepEqual([asked[0]?.title, asked[0]?.initial], ['Edit description', 'Old']);
});

test('a new title is sent without the spaces around it', async () => {
  const { context, edits, sent, asked } = setup(['  New title ']);
  await retitle(context, issueRead());
  assert.equal(asked[0]?.initial, 'Broken thing');
  assert.deepEqual(edits, [{ kind: 'title', title: 'New title' }]);
  assert.equal(sent[0]?.done, 'Title saved.');
});

test('a title that stays, is left or is empty sends nothing', async () => {
  const closed = setup();
  await retitle(closed.context, issueRead({ title: null }));
  assert.deepEqual(closed.asked, []);
  const { context, edits, notices } = setup([null, ' Broken thing ', '   ']);
  await retitle(context, issueRead());
  await retitle(context, issueRead());
  await retitle(context, issueRead());
  assert.deepEqual(edits, []);
  assert.deepEqual(notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);
});

test('a change of state asks first', async () => {
  const { context, edits, sent } = setup([false, true]);
  await changeIssueState(context, CLOSE);
  assert.deepEqual(edits, []);
  await changeIssueState(context, CLOSE);
  assert.deepEqual(edits, [{ kind: 'close' }]);
  assert.equal(sent[0]?.done, 'Close issue: done.');
});

test('an action is sent with what it asked, and one that takes the issue away says it is gone', async () => {
  let gone = 0;
  const leave = (): void => {
    gone += 1;
  };
  const action = (params: Record<string, unknown> | null, isGone = false): IssueAction => ({ title: 'Act', gone: isGone, ask: () => Promise.resolve(params) });
  const { context, edits } = setup();
  await runAction(context, action(null), leave);
  await runAction(context, action({ kind: 'pin' }), leave);
  await runAction(context, action({ kind: 'delete' }, true), leave);
  assert.deepEqual(edits, [{ kind: 'pin' }, { kind: 'delete' }]);
  assert.equal(gone, 1);
  const refused = setup([], { edit: () => Promise.resolve({ ok: false }) });
  await runAction(refused.context, action({ kind: 'delete' }, true), leave);
  assert.equal(gone, 1);
});

test('a side with several takes what was chosen until Done, and nothing when left', async () => {
  const { context, edits, sent } = setup(['l2', DONE, null]);
  await changeSide(context, side({ chosen: ['l1'] }));
  await changeSide(context, side());
  assert.deepEqual(edits, [{ kind: 'labels', chosen: ['l1', 'l2'] }]);
  assert.equal(sent[0]?.done, 'Labels saved.');
});

test('what is chosen and is not among the choices stays', async () => {
  const { context, edits } = setup([DONE]);
  await changeSide(context, side({ chosen: ['gone'] }));
  assert.deepEqual(edits, [{ kind: 'labels', chosen: ['gone'] }]);
});

test('a side with one only takes it, none of it, or nothing when left', async () => {
  const milestone = side({ kind: 'milestones', name: 'Milestone', single: true });
  const { context, edits, asked } = setup(['l2', '', null]);
  await changeSide(context, milestone);
  await changeSide(context, { ...milestone, chosen: ['l1'] });
  await changeSide(context, milestone);
  assert.deepEqual(edits, [
    { kind: 'labels', chosen: ['l2'] },
    { kind: 'labels', chosen: [] },
  ]);
  assert.deepEqual(
    asked.map((one) => one.initial),
    ['', 'l1', ''],
  );
  assert.equal(asked[0]?.titles?.[0], 'No milestone');
});

test('a choice that changes nothing is not sent, and a list that cannot be read is said', async () => {
  const same = setup([DONE]);
  await changeSide(same.context, side({ change: () => null }));
  assert.deepEqual(same.edits, []);
  const broken = setup([], { options: () => Promise.reject(new Error('No list.')) });
  await changeSide(broken.context, side());
  assert.deepEqual(broken.notices, [{ text: 'No list.', kind: 'error' }]);
});

test('a forge with more people than it gives asks a name', async () => {
  const names: (string | null)[] = [];
  const { context, asked } = setup(['ann', null], {
    options: async (_link, _ref, _kind, name) => {
      names.push((await name?.()) ?? null);
      return [];
    },
  });
  await changeSide(context, side({ kind: 'users', name: 'Assignees' }));
  assert.deepEqual(names, ['ann']);
  assert.equal(asked[0]?.title, 'Assignees');
});

test('while a change is on its way no text is asked for', async () => {
  const { context, asked, edits } = setup();
  const busy = whileSending(context);
  await commentOn(busy, issueRead());
  await commentAnd(busy, (body) => ({ body }), CLOSE);
  await editText(busy, 'comment', 'x', (body) => ({ body }));
  await retitle(busy, issueRead());
  await runAction(busy, { title: 'Act', ask: () => Promise.reject(new Error('asked')) }, () => undefined);
  assert.deepEqual([asked, edits], [[], []]);
});

test('a chosen one that the choices do not list stays a choice by its name, and can be taken off', async () => {
  const { context, edits, asked } = setup(['l9', DONE]);
  await changeSide(context, side({ chosen: ['l9'], held: [{ id: 'l9', title: 'far\u001b[31m away' }] }));
  assert.deepEqual(asked[0]?.titles?.slice(1), ['[x] far away', '[ ] bug', '[ ] ui']);
  assert.deepEqual(edits, [{ kind: 'labels', chosen: [] }]);
});

test('no control character of a text reaches the field it is edited in, and an untouched one is not sent', async () => {
  const { context, edits, asked } = setup(['a\nb']);
  await editText(context, 'comment', 'a\u001b[2J\r\nb\u0007', (body) => ({ body }));
  assert.equal(asked[0]?.initial, 'a\nb');
  assert.deepEqual(edits, []);
});

test('what is to be known of a quote is said over the field, with the lock', async () => {
  const { context, asked } = setup(['x', 'x']);
  await commentOn(context, issueRead(), '> q\n\n', 'It is internal.');
  await commentOn(context, issueRead({ locked: 'Locked.' }), '> q\n\n', 'It is internal.');
  assert.deepEqual(
    asked.map((one) => one.text),
    ['It is internal.', 'It is internal. · Locked.'],
  );
});
