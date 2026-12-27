// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { GithubIssueEvent, GithubIssueHead } from '@axiboard/shared/remote/dto-issues';
import type { PullRequestMessage } from '@axiboard/shared/remote/dto-review';

import { countsText, factsOf, GITHUB_QUERIES, githubChanges, githubEntry, githubLine, githubPage, marksOf, mayComment } from '../model';

const message = (extra: Partial<PullRequestMessage> = {}): PullRequestMessage => ({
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

const head = (extra: Partial<GithubIssueHead> = {}): GithubIssueHead => ({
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

const event = (type: string, extra: Partial<GithubIssueEvent> = {}): GithubIssueEvent => ({ kind: 'event', type, actor: 'ann', createdAt: '2026-12-02T10:00:00Z', ...extra });
const line = (type: string, extra: Partial<GithubIssueEvent> = {}) => {
  const entry = githubEntry(event(type, extra), 0);
  return entry.kind === 'event' ? entry.text : '';
};

describe('the list', () => {
  it('asks GitHub for a state, both when it is All', () => {
    expect(GITHUB_QUERIES).toEqual({ opened: 'is:open', closed: 'is:closed', all: '' });
  });

  it('has a row for each issue, with when it last changed', () => {
    const row = {
      id: 'I_7',
      number: 7,
      title: 'Broken',
      url: '',
      state: 'CLOSED' as const,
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
    expect(githubLine(row)).toMatchObject({ number: 7, open: false, author: 'ann', at: '2026-12-03T10:00:00Z', comments: 2, assignees: ['bob'], confidential: false });
    expect(githubLine({ ...row, updatedAt: null, state: 'OPEN' })).toMatchObject({ open: true, at: '2026-12-01T10:00:00Z' });
  });

  it('counts what is known', () => {
    expect(countsText(3, 5)).toBe('3 open, 5 closed');
    expect(countsText(3, null)).toBe('3 open');
    expect(countsText(undefined, 5)).toBe('');
    expect(countsText(null, null)).toBe('');
  });
});

describe('the page', () => {
  it('has the head of the issue and the lines under its labels', () => {
    expect(githubPage(head())).toMatchObject({ number: 7, open: true, byline: '#7 · ann', marks: '', facts: ['Assigned to bob', 'Milestone: 1.0'], body: 'It **breaks**.' });
    expect(githubPage(head({ message: null, assignees: [], milestone: null }))).toMatchObject({ byline: '#7 · ghost', facts: [], body: '' });
    expect(factsOf([], undefined, '2026-12-31')).toEqual(['Due 2026-12-31']);
  });

  it('says how it was closed, and that it is pinned or locked', () => {
    expect(githubPage(head({ state: 'CLOSED', stateReason: 'NOT_PLANNED', pinned: true, locked: true })).marks).toBe(' · closed as not planned · pinned · locked');
    expect(githubPage(head({ state: 'CLOSED', stateReason: 'COMPLETED' })).marks).toBe('');
    expect(githubPage(head({ state: 'CLOSED' })).marks).toBe('');
    expect(marksOf(false, null, undefined, '')).toBe('');
  });

  it('closes it as completed or as not planned, or opens it again, as far as the account may', () => {
    expect(githubChanges(head()).map((change) => [change.confirm, change.params])).toEqual([
      ['As completed', { kind: 'close', issueId: 'I_7', reason: 'COMPLETED' }],
      ['As not planned', { kind: 'close', issueId: 'I_7', reason: 'NOT_PLANNED' }],
    ]);
    expect(githubChanges(head({ state: 'CLOSED' })).map((change) => change.params)).toEqual([{ kind: 'reopen', issueId: 'I_7' }]);
    const none = { ...head().can, close: false, reopen: false, write: false };
    expect(githubChanges(head({ can: none }))).toEqual([]);
    expect(githubChanges(head({ can: none, state: 'CLOSED' }))).toEqual([]);
  });

  it('takes a comment, from those who may write only once it is locked', () => {
    expect(mayComment(head())).toBe(true);
    expect(mayComment(head({ locked: true }))).toBe(true);
    expect(mayComment(head({ locked: true, can: { ...head().can, write: false } }))).toBe(false);
  });
});

describe('the timeline', () => {
  it('has the comments with their reactions, and why a hidden one is hidden', () => {
    expect(
      githubEntry(
        message({
          editedAt: '2026-12-02T10:00:00Z',
          reactions: [
            { content: 'THUMBS_UP', count: 2, mine: false },
            { content: 'NEW' as never, count: 1, mine: false },
          ],
        }),
        0,
      ),
    ).toEqual({
      kind: 'comment',
      key: 'mIC_1',
      byline: 'ann',
      at: '2026-12-01T10:00:00Z',
      marks: ' · edited',
      body: 'It **breaks**.',
      reactions: '👍 2  NEW 1',
    });
    expect(githubEntry(message({ minimized: 'off-topic' }), 0)).toMatchObject({ body: '*This comment was hidden: off topic.*' });
  });

  it("has one line for an event, in the desktop's words", () => {
    expect(line('labeled', { label: { name: 'bug', color: '' } })).toBe('ann added the bug label');
    expect(line('unlabeled', { label: { name: 'bug', color: '' } })).toBe('ann removed the bug label');
    expect(line('assigned', { subject: 'ann' })).toBe('ann self-assigned this');
    expect(line('assigned', { subject: 'bob' })).toBe('ann assigned bob');
    expect(line('unassigned', { subject: 'bob' })).toBe('ann unassigned bob');
    expect(line('renamed', { from: 'a', to: 'b' })).toBe('ann changed the title from a to b');
    expect(line('closed', { message: 'not-planned' })).toBe('ann closed this as not planned');
    expect(line('closed')).toBe('ann closed this');
    expect(line('reopened')).toBe('ann reopened this');
    expect(line('milestoned', { subject: '1.0' })).toBe('ann added this to the 1.0 milestone');
    expect(line('demilestoned', { subject: '1.0' })).toBe('ann removed this from the 1.0 milestone');
    expect(line('locked')).toBe('ann locked this as resolved and limited the conversation to collaborators');
    expect(line('unlocked')).toBe('ann unlocked this conversation');
    expect(line('pinned')).toBe('ann pinned this issue');
    expect(line('unpinned')).toBe('ann unpinned this issue');
    expect(line('referenced', { subject: 'acme/app#9', to: 'Fix it', willClose: true })).toBe('ann mentioned this in acme/app#9 Fix it (it will close this issue)');
    expect(line('referenced', { subject: 'acme/app#9' })).toBe('ann mentioned this in acme/app#9');
    expect(line('added-to-board')).toBe('ann added to board');
  });
});
