// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Choice, Dialogs } from '../../../src/ui/contract';
import { pickSession, readSessions } from '../../../src/views/installers/session';
import { createFakeLink } from '../../support/fake-link';
import { SESSION_ANSWERS, row } from './fixtures';

test('the sessions that are not archived, with how they are now', async () => {
  const rows = await readSessions(createFakeLink(SESSION_ANSWERS));
  assert.deepEqual(
    rows.map(({ sessionId, cli, label, isTerminal, state, isRunning }) => [sessionId, cli, label, isTerminal, state, isRunning]),
    [
      ['idle', 'claude', 'Claude', false, 'idle', false],
      ['live', 'codex', 'Codex', false, 'running', true],
      ['shell', 'claude', 'Terminal', true, 'running', true],
      ['far', 'claude', 'Claude', false, 'idle', false],
    ],
  );
  assert.equal(rows[0]?.folder, 'demo/app');
  assert.equal(rows[3]?.projectId, null);
});

test('no states read as none running', async () => {
  const rows = await readSessions(createFakeLink({ ...SESSION_ANSWERS, 'get-session-states': null }));
  assert.ok(rows.every(({ isRunning }) => !isRunning));
});

function dialogs(answer: string | null) {
  const seen: { notices: string[]; choices: readonly Choice[] } = { notices: [], choices: [] };
  const made: Dialogs = {
    confirm: () => Promise.resolve(false),
    prompt: () => Promise.resolve(null),
    pick: ({ choices }) => {
      seen.choices = choices;
      return Promise.resolve(answer);
    },
    notice: (text) => seen.notices.push(text),
  };
  return { made, seen };
}

test('one session is asked for', async () => {
  const rows = [row(), row({ sessionId: 'b', title: 'b', isRunning: false })];
  const { made, seen } = dialogs('b');
  assert.equal(await pickSession(made, rows), rows[1]);
  assert.deepEqual(
    seen.choices.map(({ detail }) => detail),
    ['demo/app · Claude · running', 'demo/app · Claude · not running'],
  );
  assert.equal(await pickSession(dialogs(null).made, rows), null);
});

test('with no session there is nothing to ask', async () => {
  const { made, seen } = dialogs('b');
  assert.equal(await pickSession(made, []), null);
  assert.deepEqual(seen.notices, ['There is no session.']);
});
