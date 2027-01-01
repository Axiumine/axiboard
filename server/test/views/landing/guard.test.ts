// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge where a project asks a review before landing: what is missing is said, and it goes on only after a yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { landingAllowed, type Landing } from '../../../src/views/landing/guard';
import { harness } from '../../support/forges';

const COMMIT = 'a'.repeat(40);
const AT: Landing = { projectId: 'p1', folder: '/work/shop', commit: COMMIT };
const REFUSED = { ok: false, reason: 'This project asks a review before landing: no pass from Reviewer. Ask the review from the session.' };

const unread = (): Promise<never> => Promise.reject(new Error('Not read'));

test('a pass, or no rule, merges the commit with no question', async () => {
  const h = harness({ 'check-agent-landing': { ok: true } });
  assert.equal(await landingAllowed(h, AT, unread), COMMIT);
  assert.equal(h.asked.length, 0);
});

test('a refusal says what to do, and a no merges nothing', async () => {
  const h = harness({ 'check-agent-landing': REFUSED, 'allow-agent-landing': { ok: true } }, [false]);
  assert.equal(await landingAllowed(h, AT, unread), null);
  assert.match(h.asked[0]?.text ?? '', /Ask the review from the session\.\n\nMerge it anyway\?/);
  assert.equal(h.notices[0]?.text, 'Not merged: the review is missing.');
  assert.equal(h.link.callsOf('allow-agent-landing').length, 0);
});

test('a yes lets that commit land, and one the computer does not take merges nothing', async () => {
  const h = harness({ 'check-agent-landing': REFUSED, 'allow-agent-landing': { ok: true } }, [true]);
  assert.equal(await landingAllowed(h, AT, unread), COMMIT);
  assert.deepEqual(h.link.callsOf('allow-agent-landing'), [[{ projectId: 'p1', folderPath: '/work/shop', commit: COMMIT }]]);
  const refused = harness({ 'check-agent-landing': REFUSED, 'allow-agent-landing': { error: 'This is not a commit.' } }, [true]);
  assert.equal(await landingAllowed(refused, AT, unread), null);
  assert.equal(refused.notices[0]?.text, 'This is not a commit.');
});

test('a check that cannot be answered is not a yes', async () => {
  const h = harness({ 'check-agent-landing': { error: 'No folder.' } });
  assert.equal(await landingAllowed(h, AT, unread), null);
  assert.equal(h.notices[0]?.text, 'No folder.');
});

const needsCommit = (asked: unknown): unknown => (JSON.stringify(asked).includes(COMMIT) ? { ok: true } : { ok: false, reason: 'Not known.', needsCommit: true });

test('a commit the page does not know is read only where a rule asks about one', async () => {
  const none = harness({ 'check-agent-landing': { ok: true } });
  assert.equal(await landingAllowed(none, { ...AT, commit: '' }, unread), '');
  const asked = harness({ 'check-agent-landing': needsCommit });
  assert.equal(await landingAllowed(asked, { ...AT, commit: '' }, () => Promise.resolve(COMMIT)), COMMIT);
  for (const head of [undefined, '']) {
    const lost = harness({ 'check-agent-landing': needsCommit });
    assert.equal(await landingAllowed(lost, { ...AT, commit: '' }, () => Promise.resolve(head)), null);
    assert.match(lost.notices[0]?.text ?? '', /the last commit could not be read/);
  }
});
