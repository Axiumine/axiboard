// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starting a session on an issue or a merge request (src/views/forges/start-session.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { startOn, type Starter } from '../../../src/views/forges/start-session';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { scriptedDialogs, type Said } from '../../support/forges';
import { startItem } from './issue-fixtures';

const FACTORY = { folder: '/work/repo', number: 7 };

const STATE = { settings: {}, marks: [], enabled: true, defaultFolder: '/work/repo', jobs: [] };

interface Setup {
  readonly said?: readonly Said[];
  readonly answers?: Answers;
  readonly options?: FakeLinkOptions;
}

function setup({ said = [], answers = {}, options = {} }: Setup = {}) {
  const scripted = scriptedDialogs(said);
  const link = createFakeLink({ 'get-factory-state': STATE, 'factory-action': { ok: true }, ...answers }, options);
  const opened: [string, ViewTarget][] = [];
  const navigation = {
    open: (viewId: string, target: ViewTarget) => {
      opened.push([viewId, target]);
    },
    close: () => undefined,
    follow: () => undefined,
  };
  const starter: Starter = { link, dialogs: scripted.dialogs, navigation, projectId: 'p1' };
  return { ...scripted, link, opened, starter };
}

const FORM = ['sessions.new', { projectId: 'p1', focusOn: { prompt: 'Work on it.', planFile: 'issues', planText: 'o/r#7' } }];

test('with nothing else to offer, the new session form opens with the message and the item', async () => {
  const { starter, opened, asked } = setup({ options: { missing: ['start-agent-duel', 'get-factory-state'] } });
  await startOn(starter, startItem({ factory: FACTORY }));
  assert.deepEqual(opened, [FORM]);
  assert.deepEqual(asked, []);
});

test('an issue the factory could take offers it, and the cursor starts on the session', async () => {
  const { starter, opened, asked, notices, link } = setup({ said: ['factory'] });
  await startOn(starter, startItem({ factory: FACTORY }));
  assert.deepEqual(asked[0]?.titles, ['Build with the factory', 'Start a session on this', 'Try with two agents…']);
  assert.equal(asked[0].initial, 'session');
  assert.equal(asked[0].title, 'Start a session on o/r#7');
  assert.deepEqual(link.callsOf('factory-action'), [['p1', { op: 'enqueue', keys: ['issue:7'] }]]);
  assert.deepEqual(notices, [{ text: 'Added to the factory’s queue.', kind: 'info' }]);
  assert.deepEqual(opened, []);
});

test('a factory that refuses is said', async () => {
  const { starter, notices } = setup({ said: ['factory'], answers: { 'factory-action': { error: 'Turned off.' } } });
  await startOn(starter, startItem({ factory: FACTORY }));
  assert.deepEqual(notices, [{ text: 'Turned off.', kind: 'error' }]);
});

test('the session and two agents open their forms, and leaving the menu opens nothing', async () => {
  const { starter, opened } = setup({ said: ['session', 'duel', null, 'factory'] });
  const item = startItem({ kind: 'gitlab-mrs' });
  await startOn(starter, item);
  await startOn(starter, item);
  await startOn(starter, item);
  await startOn(starter, item);
  assert.deepEqual(opened, [
    ['sessions.new', { projectId: 'p1', focusOn: { prompt: 'Work on it.', planFile: 'gitlab-mrs', planText: 'o/r#7' } }],
    ['agents.duel-start', { projectId: 'p1', focusOn: { title: 'o/r#7', prompt: 'Work on it.' } }],
  ]);
});

test('a factory that is off, reduced or cannot be read offers nothing of it', async () => {
  const states: unknown[] = [{ ...STATE, enabled: false }, { enabled: true, jobs: [] }, { settings: {}, enabled: true, jobs: [] }, { error: 'Cannot.' }];
  for (const state of states) {
    const { starter, asked } = setup({ said: [null], answers: { 'get-factory-state': state } });
    await startOn(starter, startItem({ factory: FACTORY }));
    assert.deepEqual(asked[0]?.titles, ['Start a session on this', 'Try with two agents…']);
  }
});

test('without two agents, the factory and the session are offered', async () => {
  const { starter, asked } = setup({ said: [null], options: { missing: ['start-agent-duel'] } });
  await startOn(starter, startItem({ factory: FACTORY }));
  assert.deepEqual(asked[0]?.titles, ['Build with the factory', 'Start a session on this']);
});
