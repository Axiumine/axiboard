// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the question of quitting says of the work handed over for tonight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { whenText } from '@axiboard/shared/agents-away-unattended';
import { quitText, stopAllText } from '../../src/ui/quit-text';
import { createFakeLink, type FakeLink } from '../support/fake-link';

const SOON = Date.now() + 3_600_000;
const GOES_ON = 'Sessions go on running. Schedules, notifications and phone access stop.';

const item = (id: string, status: string, startAt: number): Record<string, unknown> => ({ id, status, startAt });

const engine = (night: readonly Record<string, unknown>[]): FakeLink =>
  createFakeLink({
    'get-global-settings': { values: {}, options: { terminalEngine: { engine: 'herdr' } } },
    'get-unattended-state': { waits: [], night },
  });

test('quitting names what still waits for the night, and from when', async () => {
  const one = engine([item('a', 'queued', SOON), item('b', 'running', SOON - 1000), item('c', 'review', SOON - 2000)]);
  assert.equal(await quitText(one), `${GOES_ON} 1 item handed over waits to start, from ${whenText(SOON)}: it will not while Axiboard Server is closed.`);
  const two = engine([item('a', 'queued', SOON + 7_200_000), item('b', 'queued', SOON)]);
  assert.equal(await quitText(two), `${GOES_ON} 2 items handed over wait to start, the first from ${whenText(SOON)}: they will not while Axiboard Server is closed.`);
});

test('quitting says nothing of the night when nothing waits, or the engine does not say', async () => {
  assert.equal(await quitText(engine([item('c', 'cancelled', SOON)])), GOES_ON);
  const silent = createFakeLink({
    'get-global-settings': { values: {}, options: { terminalEngine: { engine: 'herdr' } } },
    'get-unattended-state': () => {
      throw new Error('not now');
    },
  });
  assert.equal(await quitText(silent), GOES_ON);
});

test('the queue is read when the question is asked, not before', async () => {
  const link = engine([]);
  assert.deepEqual(link.callsOf('get-unattended-state'), []);
  await quitText(link);
  assert.equal(link.callsOf('get-unattended-state').length, 1);
});

test('a download of a new version that the quit stops is said, by both questions, and none other', async () => {
  const link = engine([]);
  const stops = ' Axiboard Server 2.0.0 is being downloaded: quitting stops it, and nothing of it is kept.';
  link.answer('updater-state', { mode: 'auto', phase: 'downloading', version: '2.0.0', percent: 40 });
  assert.equal(await quitText(link), `${GOES_ON}${stops}`);
  assert.ok((await stopAllText(link, 2)).endsWith(stops));
  link.answer('updater-state', { mode: 'auto', phase: 'ready', version: '2.0.0' });
  assert.equal(await quitText(link), GOES_ON);
  // An engine with no updates at all is not asked.
  const without = createFakeLink({ 'get-global-settings': { values: {}, options: { terminalEngine: { engine: 'herdr' } } }, 'get-unattended-state': { waits: [], night: [] } }, { missing: ['updater-state'] });
  assert.equal(await quitText(without), GOES_ON);
  assert.deepEqual(without.callsOf('updater-state'), []);
});
