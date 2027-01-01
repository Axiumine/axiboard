// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The chat opened at a call, as from the Activity: its group is opened, and older messages are read until it is there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/sessions/index';
import { wantedCall } from '../../src/views/sessions/chat-jump';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { viewIn } from './support/pick';
import { renderView } from './support/screens';

const chat = viewIn(VIEWS, 'sessions.chat');
const AT = '2026-12-02T14:00:00.000Z';
const LATER = '2026-12-02T15:00:00.000Z';

const entry = (type: string, content: unknown) => ({ type, timestamp: AT, message: { role: type, content } });
const call = (id: string, command: string) => ({ type: 'tool_use', id, name: 'Bash', input: { command } });

const engine = (answers: Record<string, unknown>): FakeLink =>
  createFakeLink({
    'get-project-tree': { projects: [] },
    'get-projects': [{ folder: 'f', projectPath: '/p', sessions: [{ sessionId: 's1', projectPath: '/p', name: 'Chatty' }] }],
    'get-session-states': [{ sessionId: 's1' }],
    'get-session-notices': {},
    'get-confirmations': [],
    'get-asked-permission': null,
    ...answers,
  });

const opened = (link: FakeLink, id: string) => renderView(chat, { sessionId: 's1', focusOn: { call: id, at: LATER } }, link, { width: 100, height: 40 });

test('the call asked for, if any', () => {
  assert.equal(wantedCall({}), null);
  assert.equal(wantedCall({ focusOn: {} }), null);
  assert.deepEqual(wantedCall({ focusOn: { call: 'a' } }), { id: 'a', at: '' });
});

test('a call inside a run of steps opens the run', async () => {
  const link = engine({ 'read-session-tail': { entries: [entry('user', 'Go'), entry('assistant', [call('t1', 'echo one'), call('t2', 'echo two')])], cursor: 1 } });
  const screen = await opened(link, 't2');
  assert.match(await screen.frame(), /▾ Ran 2 commands[\s\S]*echo two/);
  await screen.run(() => link.emit('projects-changed'));
});

test('the call is on screen, however much was said after it', async () => {
  const after = Array.from({ length: 30 }, (_, at) => entry('assistant', [{ type: 'text', text: `later ${String(at)}` }]));
  // A call with no time of its own is one of the calls all the same.
  const undated = { type: 'assistant', message: { role: 'assistant', content: [call('t0', 'echo undated')] } };
  const link = engine({ 'read-session-tail': { entries: [entry('user', 'Go'), undated, entry('assistant', [call('t1', 'echo target')]), ...after], cursor: 1 } });
  const screen = await renderView(chat, { sessionId: 's1', focusOn: { call: 't1', at: LATER } }, link, { width: 100, height: 20 });
  assert.match(await screen.frame(), /echo target/);
  await screen.destroy();
});

test('an older call is read for, once for each page of messages, and selected', async () => {
  let given: ((answer: unknown) => void) | undefined;
  const link = engine({
    'read-session-tail': { entries: [entry('user', 'Now')], cursor: 10, earlier: 12, before: 99 },
    'read-session-entries': { entries: [], cursor: 10 },
    'read-session-before': () =>
      new Promise((resolve) => {
        given = resolve;
      }),
  });
  const screen = await opened(link, 'old');
  await screen.run(() => link.emit('projects-changed'));
  assert.equal(link.callsOf('read-session-before').length, 1);
  await screen.run(() => given?.({ entries: [entry('assistant', [call('old', 'echo then')])], earlier: 0 }));
  assert.match(await screen.frame(), /echo then[\s\S]*Now/);
});

test('a call that is nowhere leaves the chat as it is', async () => {
  const link = engine({ 'read-session-tail': { entries: [entry('user', 'Only words')], cursor: 1 } });
  const screen = await opened(link, 'gone');
  assert.match(await screen.frame(), /Only words/);
  assert.equal(link.callsOf('read-session-before').length, 0);
});

test('"/" opens the commands of the session, to come back to the message box', async () => {
  const link = engine({ 'read-session-tail': { entries: [entry('user', 'Hello')], cursor: 1 } });
  const inProject = await renderView(chat, { sessionId: 's1', projectId: 'p1' }, link, { width: 100, height: 40 });
  await inProject.press('/');
  assert.deepEqual(inProject.place(), { viewId: 'agent-setup.catalog', target: { sessionId: 's1', projectId: 'p1', focusOn: { from: 'chat' } } });
  const alone = await renderView(chat, { sessionId: 's1' }, link, { width: 100, height: 40 });
  await alone.press('/');
  assert.deepEqual(alone.place(), { viewId: 'sessions.commands', target: { sessionId: 's1', focusOn: { from: 'chat' } } });
});
