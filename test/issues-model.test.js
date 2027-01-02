// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const { countsText, DELETE_COMMENT_TEXT, deleteIssueText, factsOf, GITHUB_QUERIES, githubChanges, githubEntry, githubLine, githubPage, ISSUE_STATES, LOCK_REASONS, marksOf, mayComment, NOTICE_MS } = require('../shared/src/issues-model.ts');

const { describe, it } = test;

const message = (extra = {}) => ({
  kind: 'comment',
  id: 'IC_1',
  url: 'https://github.com/acme/app/issues/7#1',
  author: 'ann',
  avatar: null,
  association: 'MEMBER',
  body: 'It **breaks**.',
  bodyHtml: '',
  createdAt: '2026-12-01T10:00:00Z',
  editedAt: null,
  mine: false,
  can: { update: false, delete: false, minimize: false, react: true },
  minimized: null,
  reactions: [],
  ...extra,
});

const head = (extra = {}) => ({
  id: 'I_7',
  number: 7,
  title: 'Broken',
  url: 'https://github.com/acme/app/issues/7',
  state: 'OPEN',
  stateReason: null,
  locked: false,
  lockReason: null,
  pinned: false,
  createdAt: '2026-12-01T10:00:00Z',
  closedAt: null,
  message: message(),
  commentCount: 0,
  labels: [{ id: 'L', name: 'bug', color: 'd73a4a', description: '' }],
  assignees: [{ id: 'U', login: 'bob', name: 'Bob', avatar: null }],
  milestone: { id: 'M', number: 1, title: '1.0', dueOn: null, state: 'OPEN' },
  participants: { totalCount: 1, items: [] },
  can: { update: true, close: true, reopen: true, react: true, label: true, delete: false, write: true },
  ...extra,
});

const event = (type, extra = {}) => ({ kind: 'event', type, actor: 'ann', createdAt: '2026-12-02T10:00:00Z', ...extra });
const line = (type, extra = {}) => {
  const entry = githubEntry(event(type, extra), 0);
  return entry.kind === 'event' ? entry.text : '';
};

describe('the list', () => {
  it('asks GitHub for a state, both when it is All', () => {
    assert.deepEqual(GITHUB_QUERIES, { opened: 'is:open', closed: 'is:closed', all: '' });
  });

  it('has a row for each issue, with when it last changed', () => {
    const row = {
      id: 'I_7',
      number: 7,
      title: 'Broken',
      url: '',
      state: 'CLOSED',
      stateReason: null,
      createdAt: '2026-12-01T10:00:00Z',
      closedAt: null,
      updatedAt: '2026-12-03T10:00:00Z',
      pinned: false,
      author: 'ann',
      authorAvatar: null,
      comments: 2,
      labels: [{ id: 'L', name: 'bug', color: 'd73a4a' }],
      assignees: [{ login: 'bob', avatar: null }],
      milestone: null,
    };
    assert.partialDeepStrictEqual(githubLine(row), { number: 7, open: false, author: 'ann', at: '2026-12-03T10:00:00Z', comments: 2, assignees: ['bob'], confidential: false });
    assert.partialDeepStrictEqual(githubLine({ ...row, updatedAt: null, state: 'OPEN' }), { open: true, at: '2026-12-01T10:00:00Z' });
  });

  it('counts what is known', () => {
    assert.equal(countsText(3, 5), '3 open, 5 closed');
    assert.equal(countsText(3, null), '3 open');
    assert.equal(countsText(undefined, 5), '');
    assert.equal(countsText(null, null), '');
  });
});

describe('the page', () => {
  it('has the head of the issue and the lines under its labels', () => {
    assert.partialDeepStrictEqual(githubPage(head()), { number: 7, open: true, byline: '#7 · ann', marks: '', facts: ['Assigned to bob', 'Milestone: 1.0'], body: 'It **breaks**.' });
    assert.partialDeepStrictEqual(githubPage(head({ message: null, assignees: [], milestone: null })), { byline: '#7 · ghost', facts: [], body: '' });
    assert.deepEqual(factsOf([], undefined, '2026-12-31'), ['Due 2026-12-31']);
  });

  it('says how it was closed, and that it is pinned or locked', () => {
    assert.equal(githubPage(head({ state: 'CLOSED', stateReason: 'NOT_PLANNED', pinned: true, locked: true })).marks, ' · closed as not planned · pinned · locked');
    assert.equal(githubPage(head({ state: 'CLOSED', stateReason: 'COMPLETED' })).marks, '');
    assert.equal(githubPage(head({ state: 'CLOSED' })).marks, '');
    assert.equal(marksOf(false, null, undefined, ''), '');
  });

  it('closes it as completed or as not planned, or opens it again, as far as the account may', () => {
    assert.deepEqual(
      githubChanges(head()).map((change) => [change.confirm, change.params]),
      [
        ['As completed', { kind: 'close', issueId: 'I_7', reason: 'COMPLETED' }],
        ['As not planned', { kind: 'close', issueId: 'I_7', reason: 'NOT_PLANNED' }],
      ],
    );
    assert.deepEqual(
      githubChanges(head({ state: 'CLOSED' })).map((change) => change.params),
      [{ kind: 'reopen', issueId: 'I_7' }],
    );
    const none = { ...head().can, close: false, reopen: false, write: false };
    assert.deepEqual(githubChanges(head({ can: none })), []);
    assert.deepEqual(githubChanges(head({ can: none, state: 'CLOSED' })), []);
  });

  it('takes a comment, from those who may write only once it is locked', () => {
    assert.equal(mayComment(head()), true);
    assert.equal(mayComment(head({ locked: true })), true);
    assert.equal(mayComment(head({ locked: true, can: { ...head().can, write: false } })), false);
  });
});

describe('the timeline', () => {
  it('has the comments with their reactions, and why a hidden one is hidden', () => {
    assert.deepEqual(
      githubEntry(
        message({
          editedAt: '2026-12-02T10:00:00Z',
          reactions: [
            { content: 'THUMBS_UP', count: 2, mine: false },
            { content: 'NEW', count: 1, mine: false },
          ],
        }),
        0,
      ),
      {
        kind: 'comment',
        key: 'mIC_1',
        byline: 'ann',
        at: '2026-12-01T10:00:00Z',
        marks: ' · edited',
        body: 'It **breaks**.',
        reactions: '👍 2  NEW 1',
      },
    );
    assert.partialDeepStrictEqual(githubEntry(message({ minimized: 'off-topic' }), 0), { body: '*This comment was hidden: off topic.*' });
  });

  it("has one line for an event, in the desktop's words", () => {
    assert.equal(line('labeled', { label: { name: 'bug', color: '' } }), 'ann added the bug label');
    assert.equal(line('unlabeled', { label: { name: 'bug', color: '' } }), 'ann removed the bug label');
    assert.equal(line('assigned', { subject: 'ann' }), 'ann self-assigned this');
    assert.equal(line('assigned', { subject: 'bob' }), 'ann assigned bob');
    assert.equal(line('unassigned', { subject: 'bob' }), 'ann unassigned bob');
    assert.equal(line('renamed', { from: 'a', to: 'b' }), 'ann changed the title from a to b');
    assert.equal(line('closed', { message: 'not-planned' }), 'ann closed this as not planned');
    assert.equal(line('closed'), 'ann closed this');
    assert.equal(line('reopened'), 'ann reopened this');
    assert.equal(line('milestoned', { subject: '1.0' }), 'ann added this to the 1.0 milestone');
    assert.equal(line('demilestoned', { subject: '1.0' }), 'ann removed this from the 1.0 milestone');
    assert.equal(line('locked'), 'ann locked this as resolved and limited the conversation to collaborators');
    assert.equal(line('unlocked'), 'ann unlocked this conversation');
    assert.equal(line('pinned'), 'ann pinned this issue');
    assert.equal(line('unpinned'), 'ann unpinned this issue');
    assert.equal(line('referenced', { subject: 'acme/app#9', to: 'Fix it', willClose: true }), 'ann mentioned this in acme/app#9 Fix it (it will close this issue)');
    assert.equal(line('referenced', { subject: 'acme/app#9' }), 'ann mentioned this in acme/app#9');
    assert.equal(line('added-to-board'), 'ann added to board');
  });
});

test('an event without its details still reads as a line', () => {
  assert.deepEqual(
    ['labeled', 'unlabeled', 'assigned', 'unassigned', 'renamed', 'milestoned', 'demilestoned', 'referenced'].map((type) => line(type)),
    ['ann added the  label', 'ann removed the  label', 'ann assigned ', 'ann unassigned ', 'ann changed the title from  to ', 'ann added this to the  milestone', 'ann removed this from the  milestone', 'ann mentioned this in '],
  );
});

test('the states of the list, and how long a notice stays', () => {
  assert.deepEqual(
    ISSUE_STATES.map((state) => [state.key, state.label]),
    [
      ['opened', 'Open'],
      ['closed', 'Closed'],
      ['all', 'All'],
    ],
  );
  assert.equal(NOTICE_MS, 6000);
});

const shared = require('../shared/src/issues-model.ts');

test('the choices of an issue page and the words of a locked conversation', () => {
  assert.equal(shared.ISSUE_REACTIONS.length, 8);
  assert.equal(shared.lockedWords({ lockReason: null }), 'This conversation is locked: only collaborators can comment.');
  assert.equal(shared.lockedWords({ lockReason: 'spam' }), 'This conversation is locked as spam: only collaborators can comment.');
  assert.equal(shared.wholeUploads('![a](/uploads/x.png)', { host: 'h.example.test', path: 'g/p' }), '![a](https://h.example.test/g/p/uploads/x.png)');
  assert.equal(shared.ISSUE_HIDE_REASONS[0][0], 'SPAM');
  assert.equal(shared.ISSUE_ROLES.MEMBER, 'Member');
});

test('a conversation is locked for one of the reasons GitHub takes, or for none', () => {
  assert.deepEqual(
    LOCK_REASONS.map(([reason]) => reason),
    ['OFF_TOPIC', 'RESOLVED', 'SPAM', 'TOO_HEATED', null],
  );
  assert.ok(LOCK_REASONS.every(([, label]) => label));
});

test('what cannot be undone is asked first, and a deleted issue says where it goes from', () => {
  assert.match(DELETE_COMMENT_TEXT, /cannot be undone/);
  assert.equal(deleteIssueText(7, 'GitLab'), 'Delete issue #7? It goes from GitLab for good, with its comments.');
});
