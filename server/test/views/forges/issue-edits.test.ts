// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done to an issue and a new one (src/views/forges/issue-edits.ts), with dialogs that answer from a script.
import type { IssueChange } from '@axiboard/shared/issues-model';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeIssueState, changeSide, commentOn, newIssue, retitle, type IssueContext } from '../../../src/views/forges/issue-edits';
import type { IssueService } from '../../../src/views/forges/issue-service';
import { harness, type Said, whileSending } from '../../support/forges';
import { fakeService, issueRead, side } from './issue-fixtures';

const DONE = '\u0000done';

function setup(said: readonly Said[] = [], given: Partial<IssueService> = {}) {
  const harnessed = harness({}, said);
  const fake = fakeService(given);
  const context: IssueContext = { link: harnessed.link, dialogs: harnessed.dialogs, change: harnessed.change, ref: harnessed.ref, service: fake.service };
  return { ...harnessed, ...fake, context };
}

test('a comment is written and sent', async () => {
  const { context, edits, sent, asked } = setup(['Hello']);
  await commentOn(context, issueRead());
  assert.equal(asked[0]?.title, 'Comment on #7');
  assert.deepEqual(edits, [{ kind: 'comment', body: 'Hello' }]);
  assert.equal(sent[0]?.done, 'Comment added.');
  assert.equal(sent[0].failed, 'GitHub did not do it.');
});

test('a locked conversation takes no comment, and an empty comment is not sent', async () => {
  const locked = setup();
  await commentOn(locked.context, issueRead({ comment: null }));
  assert.deepEqual(locked.notices, [{ text: 'The conversation is locked.', kind: 'error' }]);
  const empty = setup([null]);
  await commentOn(empty.context, issueRead());
  assert.deepEqual(empty.edits, []);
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
  const change: IssueChange = { confirm: 'Close', title: 'Close issue', text: 'It is closed.', destructive: true, params: { kind: 'close' } };
  const { context, edits, sent } = setup([false, true]);
  await changeIssueState(context, change);
  assert.deepEqual(edits, []);
  await changeIssueState(context, change);
  assert.deepEqual(edits, [{ kind: 'close' }]);
  assert.equal(sent[0]?.done, 'Close issue: done.');
});

test('a side with several takes what was chosen until Done, and nothing when left', async () => {
  const { context, edits, sent } = setup(['l2', DONE, null]);
  await changeSide(context, side({ chosen: ['l1'] }));
  await changeSide(context, side());
  assert.deepEqual(edits, [{ kind: 'labels', chosen: ['l1', 'l2'] }]);
  assert.equal(sent[0]?.done, 'Labels saved.');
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

test('a new issue has a title, a description and labels', async () => {
  const { context, edits, sent } = setup(['  Crash  ', 'It crashes.', 'l1', DONE]);
  await newIssue(context);
  assert.deepEqual(edits, [{ kind: 'create', title: 'Crash', body: 'It crashes.', labels: ['l1'] }]);
  assert.equal(sent[0]?.done, 'Issue created.');
});

const TEMPLATES: Partial<IssueService> = {
  templates: () =>
    Promise.resolve({
      templates: [
        { name: 'Bug', title: 'Bug: ', about: 'Something is wrong', body: 'Steps' },
        { name: 'Idea', title: 'Idea: ', about: 'Something new', body: 'Why' },
      ],
      create: (draft) => ({ kind: 'create', ...draft }),
    }),
};

test('a new issue starts from the template chosen, or from none', async () => {
  const idea = setup(['1', null], TEMPLATES);
  await newIssue(idea.context);
  assert.deepEqual(idea.asked[0]?.titles, ['Bug', 'Idea', 'Blank issue']);
  assert.equal(idea.asked[1]?.initial, 'Idea: ');
  const blank = setup(['blank', null], TEMPLATES);
  await newIssue(blank.context);
  assert.equal(blank.asked[1]?.initial, '');
  const left = setup([null], TEMPLATES);
  await newIssue(left.context);
  assert.equal(left.asked.length, 1);
});

test('a new issue left on the way, or with no title, is not made', async () => {
  const untitled = setup([' ']);
  await newIssue(untitled.context);
  assert.deepEqual(untitled.notices, [{ text: 'A title cannot be empty.', kind: 'error' }]);
  const noBody = setup(['Crash', null]);
  await newIssue(noBody.context);
  const noLabels = setup(['Crash', '', null]);
  await newIssue(noLabels.context);
  assert.deepEqual([...untitled.edits, ...noBody.edits, ...noLabels.edits], []);
});

test('a new issue says why it could not be started', async () => {
  const { context, notices } = setup([], { templates: () => Promise.reject(new Error('No templates.')) });
  await newIssue(context);
  assert.deepEqual(notices, [{ text: 'No templates.', kind: 'error' }]);
});

test('while a change is on its way no text is asked for', async () => {
  const { context, asked, edits } = setup();
  const busy = whileSending(context);
  await commentOn(busy, issueRead());
  await retitle(busy, issueRead());
  await newIssue(busy);
  assert.deepEqual([asked, edits], [[], []]);
});
