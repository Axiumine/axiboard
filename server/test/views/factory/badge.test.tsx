// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number on the Factory tab: the jobs that wait for the user.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { useBadged } from '../../../src/ui/tab-badges';
import { FactoryBadge } from '../../../src/views/factory/factory-badge';
import { state } from '../../support/factory-data';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

function Tab(): ReactNode {
  const [tab] = useBadged([{ id: 'factory.main', title: 'Factory' }]);
  return <text>{tab?.title}</text>;
}

const NOTHING = { projects: [], folders: [], live: {}, notices: { ready: new Set<string>(), attention: new Set<string>() }, confirmations: [], loading: false, error: null, reload: () => undefined };

async function badge(answers: Answers, { projectId, ...options }: FakeLinkOptions & { projectId?: string } = {}): Promise<Rendered> {
  const target = projectId ? { projectId } : {};
  return renderInShell(
    <>
      <FactoryBadge target={target} data={NOTHING} />
      <Tab />
    </>,
    createHosts(createFakeLink(answers, options), 'factory.main', target),
    { width: 60, height: 5 },
  );
}

test('the tab carries how many jobs wait for the user: questions, decisions and what is ready to merge', async (t) => {
  const screen = await badge({ 'get-factory-state': state() }, { projectId: 'p1' });
  t.after(() => screen.destroy());
  assert.match(await screen.frame(), /Factory \(5\)/);
});

test('with no project, a factory that is off or cannot be read, or a computer without one, it carries none', async (t) => {
  const cases: Parameters<typeof badge>[] = [[{ 'get-factory-state': state() }], [{ 'get-factory-state': state({ enabled: false }) }, { projectId: 'p1' }], [{ 'get-factory-state': { error: 'no' } }, { projectId: 'p1' }], [{}, { projectId: 'p1', missing: ['get-factory-state'] }]];
  for (const [answers, asked] of cases) {
    const screen = await badge(answers, asked);
    t.after(() => screen.destroy());
    assert.doesNotMatch(await screen.frame(), /\(\d\)/);
  }
});
