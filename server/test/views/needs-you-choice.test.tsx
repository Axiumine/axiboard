// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Needs you" keeps the need the person chose: over a new order of the projects, a new project and an empty moment, and
// takes its neighbour only once it is gone, with nothing left prepared for the one that went.
import type { Project } from '@axiboard/shared/remote/dto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/alerts/index';
import { createFakeLink, type Answers } from '../support/fake-link';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const needs = viewIn(VIEWS, 'alerts.needs');

const ago = (minutes: number): number => Date.now() - minutes * 60_000;
const ready = (value: unknown) => ({ state: 'ready', value, readAt: Date.now() });

const asking = (sessionId: string, name: string, minutes: number) => ({ sessionId, session: name, projectId: 'web', kind: 'permission', askedAt: ago(minutes), call: { callId: `call-${name}`, tool: 'Bash', text: `rm -rf ${name}` } });
const ONE = asking('s1', 'one', 9);
const TWO = asking('s2', 'two', 8);
const THREE = asking('s3', 'three', 7);

const project = (id: string): Project => ({ id, name: id, root: `/${id}`, status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });

const EMPTY = { jobs: [], items: [], parts: [], folders: [], target: 'main' };

interface World {
  items: unknown[];
  projects: Project[];
}

function engine(world: World, queue: unknown = EMPTY): ReturnType<typeof createFakeLink> {
  const answers: Answers = {
    'get-project-tree': () => ({ projects: world.projects }),
    'read-overview-source': (_project: unknown, name: unknown) => {
      if (name === 'waiting') return ready({ items: world.items });
      return ready(name === 'queue' ? queue : EMPTY);
    },
    'answer-permission': { ok: true },
    'merge-queue-action': { ok: true },
  };
  return createFakeLink(answers);
}

const open = (link: ReturnType<typeof createFakeLink>) => renderView(needs, {}, link, { width: 100, height: 30 });

test('the choice and what is prepared stay with their need, whatever the projects do', async () => {
  const world: World = { items: [ONE, TWO, THREE], projects: [project('web'), project('api')] };
  const link = engine(world);
  const screen = await open(link);
  await screen.press('down');
  await screen.run(() => wait(1100));
  await screen.press('y');
  assert.match(await screen.frame(), /Allow it\? Enter allows it, any other key goes back/);
  // Another project becomes the most recent, and one appears.
  world.projects = [project('api'), project('web'), project('new')];
  await screen.run(() => link.emit('projects-changed', 'project'));
  const frame = await screen.frame();
  assert.match(frame, /rm -rf two/);
  assert.match(frame, /Allow it\? Enter allows it/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-permission'), [['s2', 'call-two', true]]);
  await screen.destroy();
});

test('a need that goes leaves its neighbour chosen and nothing prepared; an empty moment forgets nothing', async () => {
  const world: World = { items: [ONE, TWO, THREE], projects: [project('web')] };
  const link = engine(world);
  const screen = await open(link);
  const read = (items: unknown[]): Promise<void> =>
    screen.run(() => {
      world.items = items;
      link.emit('overview-source-changed', null, ['waiting']);
    });
  await screen.press('down');
  await screen.run(() => wait(1100));
  await screen.press('y');
  await read([ONE, THREE]);
  assert.match(await screen.frame(), /rm -rf three/);
  assert.doesNotMatch(await screen.frame(), /Enter allows it/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('answer-permission'), []);
  await read([]);
  assert.match(await screen.frame(), /Nothing needs you/);
  await read([ONE, THREE]);
  assert.match(await screen.frame(), /rm -rf three/);
  await screen.run(() => wait(1100));
  await screen.press('n');
  assert.deepEqual(link.callsOf('answer-permission'), [['s3', 'call-three', false]]);
  await screen.destroy();
});

test('of two things that can be done, the list of them is what asks which', async () => {
  const rejected = { id: 'e1', title: 'Commit e1', state: 'rejected', sender: null, sessionId: null, since: ago(60), blockedBy: null, failure: { reason: 'checks', retry: true, files: [] }, fix: { sessionId: null, offered: true } };
  const queue = { enabled: true, unsupported: null, repository: 'web', landing: 'push', target: 'main', paused: false, drain: 'idle', problem: null, items: [rejected], titles: {} };
  const link = engine({ items: [], projects: [project('web')] }, queue);
  const screen = await open(link);
  await screen.press('b');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' ? asked.choices.map((choice) => choice.title) : [], ['Retry', 'Fixer']);
  assert.deepEqual(link.callsOf('merge-queue-action'), []);
  await screen.destroy();
});
