// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The permission asked under the chat, and what the chat says of a session that waits or went quiet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink, type Answers } from '../support/fake-link';
import { APART_MS, pass } from '../support/harness';
import { pressKey } from '../support/keys';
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
  await screen.press('y', 'n');
  assert.equal(link.callsOf('answer-permission').length, 0);
  // A message is written, and nothing of it is typed into the prompt: it would answer it.
  await screen.press('i');
  await screen.type('yes please');
  // Said once, over the box, and the keys of the answer are not offered meanwhile.
  assert.match(await screen.frame(), /Claude is asking: what you write is kept/);
  assert.match(await screen.frame(), /Leave the message \(esc\) to answer/);
  assert.ok(!screen.hints().some(({ label }) => label === 'deny' || label === 'allow'));
  await screen.press('ctrl+s');
  await screen.run(() => wait(100));
  assert.match(await screen.frame(), /Not sent: Claude is asking something in the terminal/);
  assert.match(await screen.frame(), /yes please/);
  assert.equal(link.callsOf('terminal-input').length, 0);
  await screen.press('escape');
  await screen.run(() => wait(750));
  assert.deepEqual(
    screen.hints().flatMap(({ label }) => (label === 'deny' || label === 'allow' ? [label] : [])),
    ['deny', 'allow'],
  );
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-permission'), [['s1', 'call1', true]]);
  await screen.destroy();
});

test('a letter typed for something else allows nothing: every key but Enter goes back, and does nothing else', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  // The rest of a word: "y" only prepares, and the next letter takes it back.
  await screen.press('y', 'n');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  assert.equal(link.callsOf('answer-permission').length, 0);
  // Nor does that letter do what it does by itself: "i" writes no message, Enter after it gives nothing.
  await screen.press('y', 'i', 'return');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.press('escape');
  // A fast line, with its Enter before anything was drawn.
  pass(APART_MS);
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'y');
    pressKey(screen.setup.mockInput, 'return');
  });
  assert.equal(link.callsOf('answer-permission').length, 0);
  // A paste takes it back too.
  await screen.press('y');
  await screen.paste('return');
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.destroy();
});

test('a word ending in y and its Enter allow nothing when the box was not opened', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  pass(APART_MS);
  for (const key of ['w', 'h', 'y']) await screen.run(() => pressKey(screen.setup.mockInput, key));
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.destroy();
});

test('"i" and what is typed with it answer nothing, also before the box is drawn', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  await screen.run(() => {
    pressKey(screen.setup.mockInput, 'i');
    pressKey(screen.setup.mockInput, 'n');
    pressKey(screen.setup.mockInput, 'y');
  });
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.destroy();
});

test('a prepared yes is for that request alone: another one drops it', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  await screen.press('y');
  link.answer('get-asked-permission', call('rm -rf build', 'call2'));
  await screen.run(() => wait(2200));
  assert.match(await screen.frame(), /rm -rf build/);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return', 'escape');
  assert.equal(link.callsOf('answer-permission').length, 0);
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
  await screen.press('y', 'return');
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
  // The key it names is the one that scrolls here: the arrows are the conversation's.
  assert.equal(screen.hosts.dialogs.notice.get()?.text, 'Read to the end first: ] scrolls down.');
  await screen.press(']', ']', ']', ']', ']');
  await screen.run(() => wait(200));
  assert.match(await screen.frame(), /echo line-29/);
  await screen.press('y', 'return');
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
  // While the box is written "t" is a letter, and a plan or a question says "y" or "q": leaving the box comes first.
  await screen.press('i');
  const writing = (await screen.frame()).replaceAll(/\s+/g, ' ');
  assert.doesNotMatch(writing, /press t/);
  assert.match(writing, /Claude is asking: what you write is kept, .*Leave the message \(esc\) to answer it\./);
  await screen.press('escape');
  assert.match(await screen.frame(), /press t to answer it in the terminal/);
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

test('while the session waits for an answer a file is attached to the message, and nothing is typed', async () => {
  const link = createFakeLink(session({ attention: true }, { 'get-asked-permission': null }));
  const screen = await draw(link);
  await screen.press('u');
  assert.match(await screen.frame(), /Attach a file/);
  await screen.press('escape');
  assert.equal(link.callsOf('terminal-input').length, 0);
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
  await screen.press('y', 'return');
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

test('another size of the window takes a prepared yes back, and none is taken where the command is out of sight', async () => {
  const link = createFakeLink(session({ attention: true }));
  const screen = await draw(link);
  await screen.run(() => wait(750));
  await screen.press('y');
  await screen.resize(100, 28);
  // "return" writes a message, now that nothing is prepared.
  await screen.press('return', 'escape');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.resize(100, 2);
  await screen.press('y');
  assert.match(screen.hosts.dialogs.notice.get()?.text ?? '', /the window is too small to show what it allows/);
  await screen.press('return', 'escape');
  assert.equal(link.callsOf('answer-permission').length, 0);
  await screen.resize(100, 30);
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it/);
  await screen.destroy();
});
