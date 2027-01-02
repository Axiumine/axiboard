// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap, type } from '@/agents/testing/knowledge-actions';
import ScheduleScreen from '@/app/schedule';
import SchedulesScreen from '@/app/schedules';

// A schedule just saved is in the list and in its calendar, which nothing else reads again.

let mockSchedules: object[] = [];
const mockTree = { data: { projects: [{ id: 'p', name: 'Fernwood Shop' }] }, refetch: jest.fn(async () => {}) };
jest.mock('expo-router', () => ({
  router: { push: () => {}, back: () => {} },
  Stack: { Screen: ({ options }: { options: { headerRight?: () => React.ReactElement } }) => options.headerRight?.() ?? null },
  useIsFocused: () => true,
  useLocalSearchParams: () => ({ projectId: 'p' }),
}));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/schedules/ConditionFields', () => ({ ConditionFields: () => null, useCondition: () => ({ put: () => {}, forSave: () => null }) }));
jest.mock('@/components/schedules/SessionSettings', () => ({ SessionSettings: () => null }));
jest.mock('@/projects/queries', () => ({
  useProject: () => ({ project: { name: 'Fernwood Shop', schedules: [], tracks: [] } }),
  useProjectTree: () => mockTree,
  act: async (_method: string, [spec]: [object]) => {
    mockSchedules = [...mockSchedules, { id: 'new', enabled: true, every: 'day', ...spec }];
  },
}));

const calls = (method: string) => asked(method).length;
type Fiber = { memoizedProps?: { onRefresh?: () => void } | null; return: Fiber | null };

/** What a pull of the list calls: the native control of the tests keeps no prop, so it is found above it. */
function pullOf(screen: Awaited<ReturnType<typeof show>>): () => void {
  const [control] = screen.container.queryAll((node) => node.type === 'RCTRefreshControl');
  let at = (control?.unstable_fiber ?? null) as Fiber | null;
  while (at && !at.memoizedProps?.onRefresh) at = at.return;
  if (!at) throw new Error('The list has no pull to refresh');
  return at.memoizedProps!.onRefresh!;
}

beforeEach(() => {
  newDesktop();
  desktop.methods.add('get-schedule-calendar');
  mockSchedules = [];
  Object.assign(desktop.answers, {
    'get-harnesses': () => [],
    'get-agent-actions': () => [],
    'get-project-tree': () => mockTree.data,
    'list-schedules': () => mockSchedules,
    'get-schedule-calendar': () => ({ days: [], skipped: 0 }),
  });
});
afterEach(async () => {
  await unmountAll();
});

describe('the scheduled tasks after a change', () => {
  it('lists a task saved from the form over it, and reads the calendar again', async () => {
    const screen = await show(
      <>
        <SchedulesScreen />
        <ScheduleScreen />
      </>,
    );
    expect(shows(screen, 'No scheduled tasks.')).toBe(true);
    await type(screen, 'Nightly check', 'Deploy');
    await type(screen, 'What the session should do', 'Deploy it');
    await tap(screen, 'Save');
    expect(shows(screen, 'Deploy')).toBe(true);
    expect(shows(screen, 'No scheduled tasks.')).toBe(false);
    expect([calls('list-schedules'), calls('get-schedule-calendar')]).toEqual([2, 2]);
  });

  it('reads the list and the calendar again when the screen is opened again', async () => {
    const screen = await show(<SchedulesScreen />);
    // Left and opened again: what was read is still kept.
    await screen.again(<></>);
    await screen.again(<SchedulesScreen />);
    expect([calls('list-schedules'), calls('get-schedule-calendar')]).toEqual([2, 2]);
  });

  it('reads both again on a pull', async () => {
    const screen = await show(<SchedulesScreen />);
    const pull = pullOf(screen);
    await act(async () => {
      pull();
    });
    await settle();
    expect([calls('list-schedules'), calls('get-schedule-calendar')]).toEqual([2, 2]);
  });
});
