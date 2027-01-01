// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Send back": offered while checks have failed and an agent wrote the code, and sent only after a yes that says what.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Session } from '@axiboard/shared/remote/dto';
import type { SessionPullRequest } from '@axiboard/shared/session-next-step';
import { present } from '../../../../src/common/present';
import { sendBackEntries, sendBackItems } from '../../../src/views/away/send-back';
import { harness } from '../../support/forges';

const URL = 'https://example.test/fernwood/shop/pull/7';
const session: Session = { sessionId: 's1', summary: 'Fix the cart', agentName: 'Reviewer', projectPath: '/work/shop' };
const pull: SessionPullRequest = { url: URL, repo: 'fernwood/shop', number: 7, title: 'Cart', state: 'OPEN', isDraft: false, review: null, checks: 'FAILURE' };

const ANSWERS = {
  'send-back-pull-request': { ok: true },
  'get-session-pull-requests': { bySession: { s1: [pull], s2: [pull] } },
  'get-projects': [{ folder: 'shop', projectPath: '/work/shop', sessions: [session, { sessionId: 's2', summary: 'Plain', projectPath: '/work/shop' }, { sessionId: 's3', summary: 'Other', agentName: 'Coder', projectPath: '/work/shop' }] }],
};

test('a session is offered it while its pull request has failed checks and an agent wrote it', () => {
  const h = harness(ANSWERS);
  assert.deepEqual(
    sendBackItems(h, session, [pull]).map(({ id, title, detail }) => [id, title, detail]),
    [['send-back', 'Send back to Reviewer', 'the failed checks of #7']],
  );
  assert.deepEqual(sendBackItems(h, session, [{ ...pull, checks: 'SUCCESS' }]), []);
  assert.deepEqual(sendBackItems(h, { ...session, agentName: '' }, [pull]), []);
  assert.deepEqual(sendBackItems(harness(ANSWERS, [], { missing: ['send-back-pull-request'] }), session, [pull]), []);
});

test('it says what the session gets and sends only after a yes, once', async () => {
  const h = harness(ANSWERS, [false, true, true]);
  const item = present(sendBackItems(h, session, [pull])[0], 'the entry');
  await item.run();
  assert.equal(h.link.callsOf('send-back-pull-request').length, 0);
  assert.match(present(h.asked[0]?.text, 'the question'), /Fix the cart\n\n.*\n\n“axiboard: the checks of pull request #7 failed\./);
  await Promise.all([item.run(), item.run()]);
  assert.deepEqual(h.link.callsOf('send-back-pull-request'), [['s1', URL]]);
  assert.equal(h.asked.length, 2);
  assert.deepEqual(
    h.notices.map((one) => one.text),
    ['This session is being sent to already.', 'Sent: the session has the failed checks and the comments.'],
  );
});

test('it says what the session may do: what it has while it runs, what a resume gives it while stopped', async () => {
  const asked = async (active: unknown): Promise<string> => {
    const h = harness(active === undefined ? ANSWERS : { ...ANSWERS, 'get-active-sessions': active }, [false]);
    await present(sendBackItems(h, session, [pull])[0], 'the entry').run();
    return present(h.asked[0]?.text, 'the question');
  };
  const runs = /It runs: it keeps the permissions it was started with\./;
  const stopped = /It is stopped, and is resumed with the folder’s permissions, and over them those kept from its start\./;
  const running = await asked(['s1']);
  assert.match(running, runs);
  assert.doesNotMatch(running, stopped);
  const ended = await asked(['s2']);
  assert.match(ended, stopped);
  assert.doesNotMatch(ended, runs);
  // Where it cannot be told, both are said.
  const unknown = await asked(undefined);
  assert.match(unknown, runs);
  assert.match(unknown, stopped);
});

test('what is refused is said, and the next press tries again', async () => {
  const h = harness({ ...ANSWERS, 'send-back-pull-request': { error: 'Its folder is gone.' } }, [true, true]);
  const item = present(sendBackItems(h, session, [pull])[0], 'the entry');
  await item.run();
  await item.run();
  assert.equal(h.link.callsOf('send-back-pull-request').length, 2);
  assert.equal(h.notices[0]?.text, 'Its folder is gone.');
});

test('the menu of a pull request has one entry for each session of an agent that is linked to it', async () => {
  const h = harness(ANSWERS, [true]);
  const entries = await sendBackEntries(h, { number: 7, url: URL, checks: 'ERROR' });
  assert.deepEqual(
    entries.map(({ title, detail }) => [title, detail]),
    [['Send back to Reviewer…', 'Fix the cart']],
  );
  await present(entries[0], 'the entry').run();
  assert.deepEqual(h.link.callsOf('send-back-pull-request'), [['s1', URL]]);
});

test('there is none while the checks pass, where the computer cannot, or when the sessions cannot be read', async () => {
  const of = { number: 7, url: URL, checks: 'FAILURE' };
  assert.deepEqual(await sendBackEntries(harness(ANSWERS), { ...of, checks: null }), []);
  for (const missing of ['send-back-pull-request', 'get-session-pull-requests'] as const) assert.deepEqual(await sendBackEntries(harness(ANSWERS, [], { missing: [missing] }), of), []);
  assert.deepEqual(await sendBackEntries(harness({ ...ANSWERS, 'get-session-pull-requests': { error: 'No database.' } }), of), []);
  assert.deepEqual(await sendBackEntries(harness({}), of), []);
});
