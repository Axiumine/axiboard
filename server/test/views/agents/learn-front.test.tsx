// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ways into Learn that the palette offers of what is in front.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createElement, type ReactNode } from 'react';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import { useOfferedCommands } from '../../../src/ui/command-registry';
import type { ViewTarget } from '../../../src/ui/contract';
import { useLiveSessions } from '../../../src/ui/live-sessions';
import type { Command } from '../../../src/ui/palette-model';
import { LearnFront } from '../../../src/views/agents/learn-front';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';
import { answer, notice } from '../screen';
import { engine, row, store } from './fixtures';

const plan = (phases: object[]) => ({ plan: { phases, done: 0, total: 0, next: null } });
const phases = [
  { id: 'ph1', title: 'Set up', done: true },
  { id: 'ph2', title: 'Old', done: false, archivedAt: '2026-12-01' },
  { id: 'ph3', title: 'Now', done: false },
  { title: 'No id', done: true },
];

const shown: Rendered[] = [];
afterEach(async () => {
  for (const screen of shown.splice(0)) await screen.destroy();
});

async function front(target: ViewTarget, answers: Record<string, unknown> = {}, missing: RemoteMethod[] = []) {
  const link = engine({ 'get-agent-profiles': [row()] }, { ...store(), 'get-project-plan': plan(phases), ...answers }, { missing });
  let found: readonly Command[] = [];
  function Reader(): ReactNode {
    found = useOfferedCommands();
    return null;
  }
  function Probe(): ReactNode {
    const data = useLiveSessions();
    return (
      <>
        {createElement(LearnFront, { target, data })}
        <Reader />
      </>
    );
  }
  const screen = await renderInShell(<Probe />, createHosts(link, 'probe', target));
  shown.push(screen);
  const ids = (): string[] => found.map((one) => one.id);
  const run = (id: string): Promise<void> => screen.run(() => found.find((one) => one.id === id)?.run());
  return { screen, link, ids, run };
}

test('with no project and no page of an agent in front nothing is offered, and the agents are not read', async () => {
  const { ids, link } = await front({ sessionId: 's1' });
  assert.deepEqual(ids(), []);
  assert.deepEqual(link.callsOf('get-agent-profiles'), []);
});

test('a project offers the lessons of a finished phase, picked', async () => {
  const { screen, ids, run } = await front({ projectId: 'p1' });
  assert.deepEqual(ids(), ['learn-lessons']);
  await run('learn-lessons');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.id), ['ph1', 'ph2']);
  await answer(screen, null);
  await run('learn-lessons');
  await answer(screen, 'ph2');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'lessons', projectId: 'p1', phaseId: 'ph2', phaseTitle: 'Old' } } });
});

test('a project with no finished phase says so, and a plan that cannot be read says why', async () => {
  const none = await front({ projectId: 'p1' }, { 'get-project-plan': plan([]) });
  await none.run('learn-lessons');
  assert.equal(notice(none.screen), 'No phase of this project is done yet.');
  const failed = await front({ projectId: 'p1' }, { 'get-project-plan': { error: 'No plan' } });
  await failed.run('learn-lessons');
  assert.equal(notice(failed.screen), 'No plan');
});

test('the page of an agent offers its memory and its skills', async () => {
  const { screen, ids, run } = await front({ focusOn: { id: 'a1' } });
  assert.deepEqual(ids(), ['learn-memory', 'learn-skill', 'tidy-memory']);
  await run('learn-memory');
  assert.deepEqual(screen.place().target, { focusOn: { mode: 'session', profileId: 'a1' } });
  await run('learn-skill');
  assert.deepEqual(screen.place().target, { focusOn: { mode: 'session', what: 'skill', profileId: 'a1' } });
  await run('tidy-memory');
  assert.deepEqual(screen.place().target, { focusOn: { mode: 'tidy', profileId: 'a1' } });
});

test('an engine that cannot ask a model offers none of them', async () => {
  const { ids } = await front({ sessionId: 's1', projectId: 'p1' }, {}, ['prepare-agent-learn']);
  assert.deepEqual(ids(), []);
});
