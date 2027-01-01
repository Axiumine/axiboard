// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Quit and Stop All Sessions": what it asks, what it stops, and when it does not quit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { App, createAppHosts } from '../../src/ui/app';
import type { ViewDefinition } from '../../src/ui/contract';
import { quitStoppingSessions } from '../../src/ui/quit-stop';
import { lostText, stopAllText } from '../../src/ui/quit-text';
import { createDemoLink } from '../support/demo-data';
import { createFakeLink, type Answers, type FakeLink } from '../support/fake-link';
import { draw } from '../support/harness';
import { answering } from '../views/settings/fixtures';

const HERDR = { values: {}, options: { terminalEngine: { engine: 'herdr' } } };
const QUESTION = 'Stop 2 running sessions and quit? A plain Quit leaves them running in herdr-core, to pick up on the next start. Schedules, notifications and phone access stop.';

const engine = (answers: Answers = {}): FakeLink =>
  createFakeLink({
    'get-global-settings': HERDR,
    'get-unattended-state': { waits: [], night: [] },
    'get-active-sessions': ['a', 'b', 7],
    'stop-session': { ok: true },
    ...answers,
  });

async function quitting(link: FakeLink, replies: boolean[], waitMs?: number) {
  const asked = answering(...replies);
  const done: string[] = [];
  await quitStoppingSessions({ link, dialogs: asked.dialogs, lost: ['the note'], quit: () => done.push('quit'), plain: () => done.push('plain'), waitMs });
  return { ...asked, done };
}

test('the question counts the running sessions, and a no stops nothing', async () => {
  const link = engine();
  const { shown, done } = await quitting(link, [false]);
  assert.deepEqual(
    shown.map(({ title }) => title),
    ['Quit and Stop All Sessions'],
  );
  assert.deepEqual(link.callsOf('stop-session'), []);
  assert.deepEqual(done, []);
});

test('a yes stops the sessions that were counted, then quits', async () => {
  const link = engine();
  const { done, notices } = await quitting(link, [true]);
  assert.deepEqual(link.callsOf('stop-session'), [['a'], ['b']]);
  assert.deepEqual(notices, ['Stopping the sessions…']);
  assert.deepEqual(done, ['quit']);
});

test('a session that changes its id while the question is up is stopped under the new one', async () => {
  const link = engine();
  const asked = answering(true);
  const dialogs: typeof asked.dialogs = {
    ...asked.dialogs,
    confirm: (question) => {
      link.emit('session-detected', 'a', 'a-real');
      link.emit('session-forked', 'b', 'b-fork');
      link.emit('session-forked', 'other', 'elsewhere');
      link.emit('session-detected', 'a-real', 7);
      link.emit('projects-changed');
      return asked.dialogs.confirm(question);
    },
  };
  await quitStoppingSessions({ link, dialogs, lost: [], quit: () => undefined, plain: () => undefined });
  assert.deepEqual(link.callsOf('stop-session'), [['a-real'], ['b-fork']]);
  assert.equal(link.listeners(), 0);
});

test('with none running it is the plain quit', async () => {
  const { done, shown } = await quitting(engine({ 'get-active-sessions': null }), []);
  assert.deepEqual([done, shown], [['plain'], []]);
});

test('sessions that cannot be read are said, and nothing quits', async () => {
  const link = engine({
    'get-active-sessions': () => {
      throw new Error('not now');
    },
  });
  const { done, notices } = await quitting(link, []);
  assert.deepEqual([done, notices], [[], ['not now']]);
});

/** One refuses, one fails, one had ended by itself and one says nothing. */
const REFUSED = (id: unknown): unknown => {
  if (id === 'a') return { ok: false, error: 'could not' };
  if (id === 'b') throw new Error('gone wrong');
  return id === 'c' ? { ok: false, error: 'not running' } : null;
};

test('one that did not stop is said before quitting', async () => {
  const link = engine({ 'get-active-sessions': ['a', 'b', 'c', 'd'], 'stop-session': REFUSED });
  const stayed = await quitting(link, [true, false]);
  assert.deepEqual(
    stayed.shown.map(({ title }) => title),
    ['Quit and Stop All Sessions', 'Quit anyway?'],
  );
  assert.match(JSON.stringify(stayed.shown[1]), /2 of 4 did not stop/);
  assert.deepEqual(stayed.done, []);
  assert.deepEqual((await quitting(link, [true, true])).done, ['quit']);
});

test('a session that never answers does not hold the quit for ever', async () => {
  const link = engine({ 'stop-session': () => new Promise(() => undefined) });
  const { done, shown } = await quitting(link, [true, true], 1);
  assert.equal(shown.length, 2);
  assert.deepEqual(done, ['quit']);
});

test('the words of the question, by where the sessions run', async () => {
  assert.equal(await stopAllText(engine(), 2), QUESTION);
  const inside = engine({ 'get-global-settings': { values: {}, options: { terminalEngine: { engine: 'inside' } } } });
  assert.equal(await stopAllText(inside, 1), 'Stop 1 running session and quit? Quitting stops them either way. Schedules, notifications and phone access stop.');
  const silent = engine({
    'get-global-settings': () => {
      throw new Error('not now');
    },
    'get-unattended-state': () => {
      throw new Error('not now');
    },
  });
  assert.equal(await stopAllText(silent, 2), 'Stop 2 running sessions and quit? Schedules, notifications and phone access stop.');
  assert.equal(lostText([]), '');
  assert.equal(lostText(['the note', 'your edits']), ' Not saved, and lost: the note, your edits.');
});

const VIEWS: ViewDefinition[] = [{ id: 'overview.all', title: 'Overview', scope: 'app', component: () => null }];

async function shell(link: FakeLink) {
  const quits: number[] = [];
  const screen = await draw(<App link={link} views={VIEWS} hosts={createAppHosts(VIEWS)} quit={() => quits.push(1)} />, { width: 120, height: 30 });
  await screen.press('ctrl+]', 'space');
  await screen.type('Quit and Stop');
  return { screen, quits };
}

test('the palette has it, with the question of the desktop', async () => {
  const link = createDemoLink();
  link.answer('get-active-sessions', []);
  const { screen } = await shell(link);
  await screen.press('return');
  // None runs: the plain question.
  assert.match(await screen.frame(), /Quit Axiboard Server/);
  await screen.destroy();
});

test('a second window has no such command: the sessions are the first one’s', async () => {
  const { screen } = await shell({ ...createDemoLink(), second: true });
  assert.doesNotMatch(await screen.frame(), /Quit and Stop All Sessions/);
  await screen.destroy();
});
