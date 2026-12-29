// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's overview as entries, and what GitLab's views take as an answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MrTimelineItem } from '@axiboard/shared/remote/dto-gitlab';
import { gitlabAnswer } from '../../../src/views/gitlab/gitlab-data';
import { mrEntries } from '../../../src/views/gitlab/mr-entries';
import { mrHead, note, person, thread } from './fixtures';

test('gitlabAnswer gives the answer, or an error under the words of its code', () => {
  assert.deepEqual(gitlabAnswer({ ok: true }), { ok: true });
  assert.throws(() => gitlabAnswer({ ok: false, code: 'not-found', error: 'it is gone' }), /Not found: it is gone/);
  assert.throws(() => gitlabAnswer({ ok: false }), /GitLab did not answer: GitLab did not answer/);
});

test('the description comes first, and says so when there is none', () => {
  const [written] = mrEntries(mrHead({ description: 'Line one\nline two' }), []);
  assert.equal(written?.key, 'description');
  assert.equal(written.row.detail, 'Line one line two');
  assert.equal(written.body, 'Line one\nline two');
  const [empty] = mrEntries(mrHead(), []);
  assert.equal(empty?.body, '*No description provided.*');
});

test('a note names its author, says when it was edited, and keeps its discussion', () => {
  const items: MrTimelineItem[] = [
    { kind: 'note', id: 'n1', discussionId: 'd1', note: note({ body: 'Hello\nworld', edited: true }) },
    { kind: 'note', id: 'n2', discussionId: 'd2', note: note({ author: person(2, 'bob'), body: 'Short' }) },
  ];
  const [, first, second] = mrEntries(mrHead(), items);
  assert.equal(first?.row.title, 'Ann');
  assert.equal(first.row.detail, 'Hello world');
  assert.equal(first.discussionId, 'd1');
  assert.equal(first.body, '**Ann** edited\n\nHello\nworld');
  assert.equal(second?.row.title, 'bob');
  assert.equal(second.body, '**bob** \n\nShort');
});

test('a system event is one muted line', () => {
  const [, event] = mrEntries(mrHead(), [{ kind: 'event', id: 'e1', type: 'commits', actor: person(2, 'bob'), createdAt: null, body: 'added 2 commits\n\nmore' }]);
  assert.equal(event?.row.title, 'bob added 2 commits');
  assert.equal(event.row.tone, 'muted');
  assert.equal(event.body, 'added 2 commits\n\nmore');
  assert.equal(event.note, undefined);
});

test('a thread is titled by its place or its first author, and marked when it can be resolved', () => {
  const items: MrTimelineItem[] = [
    thread({ id: 'feedbeef01', resolved: true, resolvedBy: person(3, 'cat', 'Cat'), position: { path: 'a.ts', oldLine: null, newLine: 4 }, notes: [note({ body: 'Why?' })] }),
    thread({ id: 't2', resolved: true, notes: [note({ author: person(4, 'dan') }), note({ id: 12 })] }),
    thread({ id: 't3' }),
    thread({ id: 't4', resolvable: false, notes: [] }),
  ];
  const [, resolved, unnamed, open, bare] = mrEntries(mrHead(), items);
  assert.equal(resolved?.row.title, 'a.ts:4');
  assert.equal(resolved.row.detail, '1 comment · resolved by Cat · Why?');
  assert.equal(resolved.row.mark, '✓');
  assert.equal(resolved.row.tone, 'muted');
  assert.match(resolved.body, /^\*\*a\.ts:4\*\* resolved by Cat\n\n\*\*Ann\*\*/);
  assert.equal(unnamed?.row.title, 'dan');
  assert.match(unnamed.row.detail ?? '', /2 comments · resolved by someone/);
  assert.equal(open?.row.mark, '○');
  assert.equal(open.row.tone, 'warning');
  assert.equal(open.discussionId, 't3');
  assert.equal(bare?.row.title, 'Thread');
  assert.equal(bare.row.detail, '0 comments');
  assert.equal(bare.row.mark, undefined);
});
