// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Chat's switches of Settings, Features, turned off: a question is a tool row like any other, and code has no colours.
import { viewIn } from './support/pick';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/sessions/index';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';
import { infoWith } from './settings/fixtures';

const chat = viewIn(VIEWS, 'sessions.chat');

const call = (name: string, input: unknown) => ({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name, input }] } });

/** A session whose transcript ends in this call, with both switches off. */
const engine = (name: string, input: unknown) =>
  createFakeLink({
    'get-global-settings': infoWith({ questionCards: false, chatSyntaxHighlighting: false }),
    'read-session-tail': { entries: [call(name, input)], cursor: 1 },
    'get-project-tree': { projects: [] },
    'get-projects': [{ folder: 'f', projectPath: '/p', sessions: [{ sessionId: 's1', projectPath: '/p', name: 'Chatty' }] }],
    'get-session-states': [{ sessionId: 's1' }],
    'get-session-notices': {},
    'get-confirmations': [],
    'get-asked-permission': null,
    'terminal-input': null,
  });

test('with question cards off a question is not answered from the chat', async (t) => {
  const link = engine('AskUserQuestion', { questions: [{ header: 'Color', question: 'Red or blue?', options: [{ label: 'Red' }, { label: 'Blue' }] }] });
  const screen = await renderView(chat, { sessionId: 's1' }, link, { width: 100, height: 40 });
  t.after(screen.destroy);
  assert.doesNotMatch(await screen.frame(), /1\. Red/);
  assert.ok(!screen.hints().some(({ label }) => label === 'answer'));
  await screen.press('q');
  assert.deepEqual(link.callsOf('terminal-input'), []);
});

test('with highlighting off what is said is still read, in the conversation and on its own', async (t) => {
  const screen = await renderView(chat, { sessionId: 's1' }, engine('ExitPlanMode', { plan: 'Make the map' }), { width: 100, height: 40 });
  t.after(screen.destroy);
  assert.match(await screen.frame(), /Make the map/);
  await screen.press(']', 'm');
  await screen.type('Read the plan');
  await screen.press('return');
  assert.match(await screen.frame(), /Make the map/);
  assert.ok(screen.hints().some(({ label }) => label === 'copy'));
});
