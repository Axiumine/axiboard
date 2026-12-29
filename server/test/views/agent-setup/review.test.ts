// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptReview, readReview, reviewLines, type SetupReview } from '../../../src/views/agent-setup/review';
import { fakeLink } from '../installers/fake-link';

const review: SetupReview = {
  ok: true,
  project: 'demo',
  hash: 'h1',
  files: [
    {
      path: '.mcp.json',
      status: 'changed',
      reordered: true,
      lines: [
        { sign: '+', text: 'a', line: 1 },
        { sign: '-', text: 'token ••••' },
        { sign: '~', text: 'key', line: 3 },
      ],
    },
  ],
};

test('the changes, or why there are none', async () => {
  const { link, calls } = fakeLink({ 'get-agent-setup-changes': review });
  assert.equal(await readReview(link, 'p1'), review);
  assert.deepEqual(calls, [['get-agent-setup-changes', 'p1']]);
  await assert.rejects(readReview(fakeLink({ 'get-agent-setup-changes': { ok: false, error: 'No such project.' } }).link, 'p1'), { message: 'No such project.' });
});

test('the yes, a setup that changed again and a refusal', async () => {
  const answer = (done: unknown) => acceptReview(fakeLink({ 'accept-agent-setup': done }).link, 'p1', 'h1');
  assert.equal(await answer({ ok: true }), 'reviewed');
  assert.equal(await answer({ ok: false, error: 'CHANGED' }), 'changed');
  await assert.rejects(answer({ ok: false }), { message: 'Not marked as reviewed' });
});

test('the lines of a review', () => {
  assert.deepEqual(
    reviewLines(review).map(({ tone, text }) => [tone, text]),
    [
      ['heading', 'demo'],
      ['note', 'Secret values are hidden. Open the file on the computer to read it.'],
      ['warning', 'Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.'],
      ['heading', '.mcp.json changed'],
      ['note', 'Lines were reordered'],
      ['added', '+ 1  a'],
      ['removed', '-   token ••••'],
      ['changed', '~ 3  key (value changed)'],
    ],
  );
});

test('a review with nothing changed', () => {
  assert.deepEqual(
    reviewLines({ ...review, project: '', files: [] }).map(({ text }) => text),
    ['Secret values are hidden. Open the file on the computer to read it.', 'Nothing has changed since you last reviewed it.'],
  );
});
