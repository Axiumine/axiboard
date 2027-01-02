// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useEffect } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useProjectUiStore } from '@/projects/ui-store';
import { useHeldTab, type HeldStart } from '../useHeldTab';
import type { ProjectNav } from '../useProjectTab';

// The place of a project's page beside the map or in a window: its own, never the one the project's screen remembers.

let mockHeld: (() => void)[] = [];
jest.mock('@/overview/edit/leave', () => ({ afterOverview: (_id: string, go: () => void) => void mockHeld.push(go) }));
jest.mock('expo-router', () => ({}));
jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));

let nav: ProjectNav;
let root: ReturnType<typeof createRoot>;
function Page({ start, hasAny }: { start: HeldStart; hasAny: boolean }) {
  const held = useHeldTab('p', hasAny, start);
  useEffect(() => {
    nav = held;
  });
  return null;
}
const open = (start: HeldStart, hasAny = false) => act(async () => root.render(<Page key={JSON.stringify(start)} start={start} hasAny={hasAny} />));
const at = () => [nav.tab, nav.sessionId, nav.mode];
const does = (change: () => void) => act(async () => change());

beforeEach(() => {
  mockHeld = [];
  useProjectUiStore.setState({ byProject: {} } as never);
  root = createRoot();
});
afterEach(() => act(async () => root.unmount()));

it('starts on the session asked for, and goes to another, to its views and to the cards', async () => {
  await open({ tab: 'session', session: 's1', view: 'chat' });
  expect([...at(), nav.view]).toEqual(['session', 's1', 'session', 'chat']);
  await does(nav.chooseView);
  expect(nav.view).toBeUndefined();
  await does(() => nav.openSession('s2', 'terminal'));
  expect([...at(), nav.view]).toEqual(['session', 's2', 'session', 'terminal']);
  await does(() => nav.showMode('cards'));
  expect(at()).toEqual(['session', 's2', 'cards']);
});

it('leaves what the project remembers alone: its own screen may be there too', async () => {
  useProjectUiStore.getState().patch('p', { tab: 'git', session: 'old' });
  await open({ tab: 'session', session: 's1' });
  await does(() => nav.selectTab('plan'));
  expect(nav.tab).toBe('plan');
  expect(useProjectUiStore.getState().get('p')).toMatchObject({ tab: 'git', session: 'old' });
});

it('has the last session of the project, or its cards, where none was asked for, and Overview with nothing to show', async () => {
  await open({ tab: 'session' });
  expect([nav.tab, nav.hasSessions]).toEqual(['overview', false]);
  await open({ tab: 'session' }, true);
  expect(at()).toEqual(['session', null, 'cards']);
  useProjectUiStore.getState().patch('p', { session: 'old' });
  await open({ tab: 'session', view: 'chat' });
  expect(at()).toEqual(['session', 'old', 'session']);
});

it('leaves an Overview that is being composed only once the user said what becomes of it', async () => {
  await open({ tab: 'overview' }, true);
  await does(() => nav.selectTab('plan'));
  expect(nav.tab).toBe('overview');
  await does(() => mockHeld[0]!());
  expect(nav.tab).toBe('plan');
  await does(() => nav.selectTab('overview'));
  expect([nav.tab, mockHeld.length]).toEqual(['overview', 1]);
});
