// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conversation as entries (pull-entries.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequestReaction, TimelineCommit, TimelineEvent } from '@axiboard/shared/remote/dto-review';
import { messageEntry, pullEntries, reactionsText } from '../../../src/views/github/pull-entries';
import { aHead, aMessage, aThread } from './pull-fixtures';

const aTimelineCommit = (oid: string, headline: string): TimelineCommit => ({ kind: 'commit', oid, short: oid, headline, author: 'ann', createdAt: null, checks: null, url: '' });

test('reactions read as their emoji, an unknown one as its name', () => {
  const odd: PullRequestReaction = { content: 'EYES', count: 3, mine: false };
  Reflect.set(odd, 'content', 'PARTY');
  assert.equal(reactionsText([{ content: 'HEART', count: 1, mine: true }, odd]), '❤️ 1  PARTY 3');
});

test('a message shows who did what, its words and its reactions', () => {
  const entry = messageEntry('k', aMessage({ editedAt: '2026-01-02T00:00:00Z', body: 'two\nlines', reactions: [{ content: 'ROCKET', count: 2, mine: false }] }));
  assert.equal(entry.row.title, 'bob commented');
  assert.equal(entry.row.detail, 'edited · two lines');
  assert.equal(entry.body, '**bob commented** edited\n\ntwo\nlines\n\n🚀 2');
});

test('a hidden message and an empty one say so', () => {
  const hidden = messageEntry('k', aMessage({ minimized: 'off_topic' }));
  assert.match(hidden.body, /\*This comment was hidden: off topic\.\*/);
  assert.equal(hidden.row.detail, '*This comment was hidden: off topic.*');

  const empty = messageEntry('k', aMessage({ body: '  ' }));
  assert.match(empty.body, /\*No description provided\.\*/);
});

test('the description comes first, then each block of the timeline', () => {
  const event: TimelineEvent = { kind: 'event', type: 'closed', actor: 'bob', createdAt: null };
  const gone = aTimelineCommit('c3', 'Third');
  Reflect.deleteProperty(gone, 'author');
  const review = aMessage({ kind: 'review', id: 'R1', body: '', state: 'COMMENTED' });
  const items = [aTimelineCommit('c1', 'One'), aTimelineCommit('c2', 'Two'), event, review, gone];
  const threads = [aThread({ reviewId: 'R1', line: null, resolved: true, outdated: true }), aThread({ id: 'T2', resolved: true, resolvedBy: 'cat' }), aThread({ id: 'T3' })];
  const entries = pullEntries(aHead(), items, threads, false);
  assert.deepEqual(
    entries.map((entry) => entry.row.title),
    ['ann opened this', 'ann added 2 commits', 'bob closed this', 'bob reviewed', '  src/a.ts', 'ghost added 1 commit', '  src/a.ts:3', '  src/a.ts:3'],
  );
  assert.equal(entries[1]?.row.detail, 'One, Two');
  assert.equal(entries[1].body, '**ann added 2 commits**\n\n- `c1` One\n- `c2` Two');
  assert.equal(entries[2]?.body, 'bob closed this');
  assert.equal(entries[4]?.row.detail, '1 comment · resolved by someone · outdated');
  assert.equal(entries[4].row.mark, '✓');
  assert.equal(entries[4].row.tone, 'muted');
  assert.match(entries[4].body, /^\*\*src\/a\.ts\*\* resolved by someone · outdated\n\n```diff\n@@/);
  assert.equal(entries[6]?.row.detail, '1 comment · resolved by cat');
  assert.equal(entries[7]?.row.mark, '○');
  assert.equal(entries[7].row.tone, 'warning');
});

test('the description keeps only what a description may do', () => {
  const [first] = pullEntries(aHead(), [], [], false);
  assert.deepEqual(first?.message?.can, { update: true, delete: false, minimize: false, react: true });
});
