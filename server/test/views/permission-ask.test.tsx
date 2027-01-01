// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permission asked under the chat, and what the chat says of a session that waits or went quiet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeMessage } from '../../src/views/sessions/chat-answers';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink, type Answers } from '../support/fake-link';
import { fakeDialogs } from './support/fakes';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const chat = viewIn(VIEWS, 'sessions.chat');

const call = (text: string, callId = 'call1') => ({ callId, tool: 'Bash', text });

const session = (state: Record<string, unknown>, more: Answers = {}): Answers => ({
  'get-project-tree': { projects: [] },
  'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's1', projectPath: '/w', name: 'Fix login' }] }],
  'get-session-states': [{ sessionId: 's1', ...state }],
  'get-session-notices': {},
  'get-confirmations': [],
  'read-session-tail': { entries: [], cursor: 1 },
  'get-asked-permission': call('npm test'),
  'answer-permission': { ok: true },
  ...more,
});

const draw = (link: ReturnType<typeof createFakeLink>, height = 30) => renderView(chat, { sessionId: 's1' }, link, { width: 100, height });

test('the command is read whole, and n and y answer it only after a moment', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  const frame = await screen.frame();
  assert.match(frame, /Claude wants to run a command/);
  assert.match(frame, /npm test/);
  assert.match(frame, /wait a moment|scrolls to the end/);
  assert.doesNotMatch(frame, /press t to answer/);
  // Nothing else is typed into the prompt: a message would answer it.
  await screen.press('i');
  assert.match(await screen.frame(), /Not sent: Claude is asking something in the terminal/);
  assert.equal(link.callsOf('terminal-input').length, 0);
  await screen.press('y', 'n');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.run(() => wait(750));
  await screen.press('y');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', true]]);
  await screen.destroy();
});

test('what the computer refuses is said, and n denies', async () => {
  const link = createFakeLink(session({ attention: true }, { 'answer-permission': { error: 'The session does not ask this any more.' } }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', false]]);
  assert.match(await screen.frame(), /does not ask this any more/);
  link.answer('answer-permission', () => Promise.reject(new Error('no terminal')));
  await screen.press('y');
  assert.match(await screen.frame(), /no terminal/);
  await screen.destroy();
});

test('a long command is allowed only once its end was seen', async () => {
  const long = Array.from({ length: 30 }, (_, line) => `echo line-${line}`).join('\n');
  const link = createFakeLink(session({ attention: true }, { 'get-asked-permission': call(long) }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  assert.match(await screen.frame(), /scrolls to the end/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.press(']', ']', ']', ']', ']');
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /echo line-29/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-permission').length, 1);
  await screen.press('[');
  await screen.destroy();
});

test('it is read again while the session waits, and goes when nothing is asked', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  assert.match(await screen.frame(), /Claude wants to run a command/);
  link.answer('get-asked-permission', null);
  await screen.run(() => wait(2200));
  const frame = await screen.frame();
  assert.doesNotMatch(frame, /Claude wants/);
  assert.match(frame, /press t to answer it in the terminal/);
  await screen.destroy();
});

test('a session that does not wait is not asked, and one gone quiet says so', async () => {
  const quiet = { workingSince: Date.now() - 3_600_000, since: Date.now() - 720_000 };
  const link = createFakeLink(session({ busy: true, quiet }));
  const screen = await draw(link);
  assert.match(await screen.frame(), /Working for 1h · quiet for 12m/);
  await screen.run(() => wait(2200));
  assert.equal(link.callsOf('get-asked-permission').length, 0);
  await screen.destroy();
});

test('a message is not typed into a prompt that came while it was written', async () => {
  const asking = { 'get-session-states': [{ sessionId: 's1', attention: true }], 'get-confirmations': [], 'terminal-input': null };
  const link = createFakeLink(asking);
  const dialogs = fakeDialogs('yes please');
  let sent = false;
  await writeMessage(link, dialogs, { current: 's1', cli: 'Codex' }, () => (sent = true));
  assert.deepEqual([link.callsOf('terminal-input').length, sent], [0, false]);
  assert.deepEqual(dialogs.notices, ['Not sent: Codex is asking something in the terminal. Answer it there first.']);
  // A question of Axiboard's own marks the session too, and nothing of it is answered by what is typed.
  const ours = createFakeLink({ ...asking, 'get-confirmations': [{ id: 'c1', sessionId: 's1' }] });
  await writeMessage(ours, fakeDialogs('hi'), { current: 's1' }, () => (sent = true));
  assert.equal(sent, true);
  const older = createFakeLink(asking, { missing: ['get-confirmations'] });
  const told = fakeDialogs('hi');
  await writeMessage(older, told, { current: 's1' }, () => undefined);
  assert.deepEqual([older.callsOf('terminal-input').length, told.notices.length], [0, 1]);
});

test('while the session waits for an answer nothing is attached, whatever it asks', async () => {
  const link = createFakeLink(session({ attention: true }, { 'get-asked-permission': null }));
  const screen = await draw(link);
  await screen.press('u');
  assert.match(await screen.frame(), /Not sent: Claude is asking something in the terminal/);
  assert.equal(link.callsOf('save-session-attachment').length, 0);
  await screen.destroy();
});

test('a command on one long line is wrapped, and allowed only once its last part was seen', async () => {
  const long = `echo ${'x'.repeat(1500)}\nTHE-END`;
  const link = createFakeLink(session({ attention: true }, { 'get-asked-permission': call(long) }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  const first = await screen.frame();
  assert.match(first, /scrolls to the end/);
  assert.doesNotMatch(first, /THE-END/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.press(']', ']', ']');
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /THE-END/);
  await screen.press('y');
  assert.equal(link.callsOf('answer-permission').length, 1);
  await screen.destroy();
});

test('Continue in starts on the CLI the offer names', async () => {
  const handoff = viewIn(VIEWS, 'sessions.handoff');
  const link = createFakeLink({
    'plan-continuation': { cli: 'claude', title: 'Fix login', head: 'Read it.', instructions: '', projectPath: '/w', running: false },
    'get-harnesses': [
      { id: 'claude', label: 'Claude', enabled: true },
      { id: 'codex', label: 'Codex', enabled: true },
    ],
    'get-effective-settings': {},
  });
  const screen = await renderView(handoff, { sessionId: 's1', focusOn: { runtime: 'codex' } }, link, { width: 120, height: 60 });
  assert.match(await screen.frame(), /Codex/);
  assert.match(await screen.frame(), /What it reads is sent to OpenAI/);
  await screen.destroy();
});
