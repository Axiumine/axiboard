// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, shows, tap } from '@/agents/testing/knowledge-actions';
import SchedulesScreen from '@/app/schedules';

// Why a scheduled task did not start, in the list of the tasks: one that waits for the user's yes at the computer, for one.

jest.mock('expo-router', () => ({ router: { push: () => {} }, useLocalSearchParams: () => ({}), useIsFocused: () => true }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] }, refetch: () => {} }), act: jest.fn() }));
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/schedules/ScheduleCalendar', () => ({ ScheduleCalendar: () => null }));

const task = (over: object) => ({ id: 'k', name: 'Tickets', prompt: 'Check', every: 'day', enabled: true, cwd: '/demo/shop', atHour: 3, atMinute: 0, ...over });
const at = (minute: number) => new Date(2027, 0, 2, 9, minute).toISOString();

beforeEach(() => newDesktop());
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

it('says each start that did not happen, with its reason', async () => {
  const told = alerts();
  desktop.answers['list-schedules'] = () => [
    task({
      skips: [
        { at: at(30), text: 'Waits for your yes', times: 3 },
        { at: at(0), text: 'nothing new', times: 1 },
      ],
    }),
  ];
  const screen = await show(<SchedulesScreen />);
  await settle();
  await tap(screen, 'Tickets');
  await tap(screen, 'Skipped starts…');
  expect(told.last()).toMatchObject({ title: '“Tickets” did not start', message: '2027-01-02 09:30: Waits for your yes (3 times in a row)\n\n2027-01-02 09:00: nothing new' });
});

it('offers nothing where there are none, or the computer does not say', async () => {
  desktop.answers['list-schedules'] = () => [task({})];
  const screen = await show(<SchedulesScreen />);
  await settle();
  await tap(screen, 'Tickets');
  expect(shows(screen, 'Run now')).toBe(true);
  expect(shows(screen, 'Skipped starts…')).toBe(false);
});
