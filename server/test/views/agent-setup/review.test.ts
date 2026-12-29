// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptReview, readReview, reviewLines, type SetupReview } from '../../../src/views/agent-setup/review';
import { createFakeLink } from '../../support/fake-link';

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
  const link = createFakeLink({ 'get-agent-setup-changes': review });
  assert.equal(await readReview(link, 'p1'), review);
  assert.deepEqual(link.callsOf('get-agent-setup-changes'), [['p1']]);
  await assert.rejects(readReview(createFakeLink({ 'get-agent-setup-changes': { ok: false, error: 'No such project.' } }), 'p1'), { message: 'No such project.' });
  await assert.rejects(readReview(createFakeLink({ 'get-agent-setup-changes': { ok: false } }), 'p1'), { message: 'That did not work' });
});

test('an answer that is not the changes is no review', async () => {
  await assert.rejects(readReview(createFakeLink({ 'get-agent-setup-changes': {} }), 'p1'), { message: 'The setup could not be read.' });
});

test('the yes, a setup that changed again and a refusal', async () => {
  const answer = (done: unknown) => acceptReview(createFakeLink({ 'accept-agent-setup': done }), 'p1', 'h1');
  assert.equal(await answer({ ok: true }), 'reviewed');
  assert.equal(await answer({ ok: false, error: 'CHANGED' }), 'changed');
  await assert.rejects(answer({ ok: false }), { message: 'That did not work' });
});

test('the lines of a review', () => {
  assert.deepEqual(
    reviewLines(review)
      .map(({ id }) => id)
      .slice(0, 3),
    ['0', '1', '2'],
  );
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
