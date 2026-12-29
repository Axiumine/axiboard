// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a message or a review thread (message-actions.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PullRequestMessage } from '@axiboard/shared/remote/dto-review';
import { comment, messageMenu, threadMenu } from '../../../src/views/github/message-actions';
import { harness, type Harnessed, type Said, whileSending } from '../../support/forges';
import { aMessage, aThread, editsOf, messageContextOf } from './pull-fixtures';

const OK = { 'edit-pull-request': { ok: true } };

async function chosen(message: PullRequestMessage, said: readonly Said[]): Promise<Harnessed> {
  const h = harness(OK, said);
  await messageMenu(messageContextOf(h), message);
  return h;
}

test('a comment is written, and nothing written sends nothing', async () => {
  for (const said of [null, '  ']) {
    const h = harness(OK, [said]);
    await comment(messageContextOf(h));
    assert.equal(h.link.calls.length, 0);
  }
  const h = harness(OK, ['hi']);
  await comment(messageContextOf(h));
  assert.equal(h.asked[0]?.title, 'Comment on #5');
  assert.deepEqual(editsOf(h), [{ kind: 'comment', pullRequestId: 'PR_H', body: 'hi' }]);
});

test('the menu of a comment offers what may be done', async () => {
  const h = await chosen(aMessage(), [null]);
  assert.equal(h.asked[0]?.title, "bob's message");
  assert.deepEqual(h.asked[0].titles, ['Copy link', 'Quote reply', 'Edit', 'Hide…', 'Delete…', 'Add a reaction']);

  const bare = await chosen(aMessage({ url: '', can: { update: false, delete: false, minimize: false, react: false } }), [null]);
  assert.deepEqual(bare.asked[0]?.titles, ['Quote reply']);
});

test('copy link and quote reply', async () => {
  const copied = await chosen(aMessage(), ['0']);
  assert.deepEqual(copied.copied, ['https://example.test/c/1']);

  const quoted = await chosen(aMessage(), ['1', 'reply']);
  assert.equal(quoted.asked[1]?.initial, '> Looks fine\n\n');
  assert.deepEqual(editsOf(quoted), [{ kind: 'comment', pullRequestId: 'PR_H', body: 'reply' }]);
});

test('a comment and the description are edited in their own ways', async () => {
  const left = await chosen(aMessage(), ['2', null]);
  assert.equal(left.asked[1]?.title, 'Edit comment');
  assert.equal(left.link.calls.length, 0);

  const edited = await chosen(aMessage(), ['2', 'new']);
  assert.deepEqual(editsOf(edited), [{ kind: 'comment-edit', type: 'issue', id: 'C1', body: 'new' }]);
  assert.equal(edited.sent[0]?.done, 'Comment updated.');
  assert.equal(edited.sent[0].failed, 'GitHub did not take the change.');

  const description = await chosen(aMessage({ kind: 'description' }), ['2', 'body']);
  assert.equal(description.asked[1]?.title, 'Edit description');
  assert.deepEqual(editsOf(description), [{ kind: 'body', pullRequestId: 'PR_H', body: 'body' }]);
  assert.equal(description.sent[0]?.done, 'Description updated.');
  assert.equal(description.sent[0].failed, 'GitHub did not take the description.');
});

test('a comment is hidden with a reason, and shown again', async () => {
  const left = await chosen(aMessage(), ['3', null]);
  assert.equal(left.link.calls.length, 0);

  const hidden = await chosen(aMessage(), ['3', 'SPAM']);
  assert.deepEqual(editsOf(hidden), [{ kind: 'comment-hide', id: 'C1', reason: 'SPAM' }]);

  const shown = await chosen(aMessage({ minimized: 'spam' }), ['3']);
  assert.deepEqual(editsOf(shown), [{ kind: 'comment-unhide', id: 'C1' }]);
});

test('a delete is confirmed first', async () => {
  const no = await chosen(aMessage(), ['4', false]);
  assert.equal(no.link.calls.length, 0);

  const comments = await chosen(aMessage(), ['4', true]);
  assert.deepEqual(editsOf(comments), [{ kind: 'comment-delete', type: 'issue', id: 'C1' }]);

  const review = await chosen(aMessage({ kind: 'review-comment' }), ['4', true]);
  assert.deepEqual(editsOf(review), [{ kind: 'comment-delete', type: 'review-comment', id: 'C1' }]);
});

const REACTED = aMessage({
  reactions: [
    { content: 'HEART', count: 1, mine: true },
    { content: 'ROCKET', count: 2, mine: false },
  ],
});

test('a reaction of yours is taken back, another is added, none is left', async () => {
  const back = await chosen(REACTED, ['5', 'HEART']);
  assert.deepEqual(editsOf(back), [{ kind: 'unreact', subjectId: 'C1', content: 'HEART' }]);

  const added = await chosen(REACTED, ['5', 'ROCKET']);
  assert.deepEqual(editsOf(added), [{ kind: 'react', subjectId: 'C1', content: 'ROCKET' }]);

  const left = await chosen(REACTED, ['5', null]);
  assert.equal(left.link.calls.length, 0);
});

async function onThread(said: readonly Said[], can = true): Promise<Harnessed> {
  const h = harness(OK, said);
  await threadMenu(messageContextOf(h), aThread({ can: { reply: can, resolve: can, unresolve: can } }));
  return h;
}

test('the menu of a thread offers what may be done and each comment', async () => {
  const all = await onThread([null]);
  assert.equal(all.asked[0]?.title, 'src/a.ts');
  assert.deepEqual(all.asked[0].titles, ['Reply', 'Resolve conversation', 'Unresolve conversation', "cat's comment…"]);

  const none = await onThread([null], false);
  assert.deepEqual(none.asked[0]?.titles, ["cat's comment…"]);
});

test('a thread is replied to, resolved and unresolved', async () => {
  const empty = await onThread(['0', null]);
  assert.equal(empty.link.calls.length, 0);

  const replied = await onThread(['0', 'ok']);
  assert.equal(replied.asked[1]?.title, 'Reply on src/a.ts');
  assert.deepEqual(editsOf(replied), [{ kind: 'thread-reply', threadId: 'T1', body: 'ok' }]);

  const resolved = await onThread(['1']);
  assert.deepEqual(editsOf(resolved), [{ kind: 'thread-resolve', threadId: 'T1' }]);
  assert.equal(resolved.sent[0]?.done, 'Resolved.');

  const unresolved = await onThread(['2']);
  assert.deepEqual(editsOf(unresolved), [{ kind: 'thread-unresolve', threadId: 'T1' }]);
  assert.equal(unresolved.sent[0]?.done, 'Unresolved.');
});

test('a comment of a thread has its own menu', async () => {
  const h = await onThread(['3', null]);
  assert.equal(h.asked[1]?.title, "cat's message");
});

test('while a change is on its way no text is asked for', async () => {
  const alone = harness(OK);
  await comment(whileSending(messageContextOf(alone)));
  const edit = harness(OK, ['2']);
  await messageMenu(whileSending(messageContextOf(edit)), aMessage());
  const reply = harness(OK, ['0']);
  await threadMenu(whileSending(messageContextOf(reply)), aThread({ can: { reply: true, resolve: true, unresolve: true } }));
  assert.deepEqual(
    [alone, edit, reply].map((h) => [h.asked.filter((one) => one.kind === 'prompt').length, h.link.calls.length]),
    [
      [0, 0],
      [0, 0],
      [0, 0],
    ],
  );
});
