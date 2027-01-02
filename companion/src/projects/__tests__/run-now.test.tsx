// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { asked, desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { alerts, tap } from '@/agents/testing/knowledge-actions';
import SchedulesScreen from '@/app/schedules';
import { scheduleOptions, type Run } from '@/components/project/actions';

// Run now starts a session on the computer and changes nothing on the phone: it says that it started, or why not.

jest.mock('expo-router', () => ({ router: { push: () => {}, back: () => {} }, useIsFocused: () => true, useLocalSearchParams: () => ({}) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);

const task = { id: 'k', name: 'Nightly', prompt: 'Check', every: 'day' as const, enabled: true, cwd: '/demo/shop', atHour: 3, atMinute: 0 };

beforeEach(() => {
  newDesktop();
  Object.assign(desktop.answers, { 'get-project-tree': () => ({ projects: [] }), 'list-schedules': () => [task] });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

async function runNow() {
  const questions = alerts();
  const screen = await show(<SchedulesScreen />);
  await tap(screen, 'Nightly');
  await tap(screen, 'Run now');
  expect(asked('run-schedule')).toEqual([['k']]);
  return questions;
}

describe('Run now on Schedules', () => {
  it('says that it started', async () => {
    desktop.answers['run-schedule'] = () => ({ sessionId: 's1' });
    const questions = await runNow();
    expect(questions.titles()).toEqual(['Started']);
    expect(questions.last()!.message).toContain('Nightly');
  });

  it('says why it did not', async () => {
    desktop.answers['run-schedule'] = () => ({ error: 'Not a directory: /demo/shop' });
    const questions = await runNow();
    expect(questions.asked.map((one) => [one.title, one.message])).toEqual([['That did not work', 'Not a directory: /demo/shop']]);
  });
});

describe('Run now on a project’s page', () => {
  it('says that it started only once the computer did it', async () => {
    const questions = alerts();
    const run = jest.fn<Run>(async () => {});
    const project = { id: 'p', name: 'Fernwood Shop' } as Parameters<typeof scheduleOptions>[0];
    scheduleOptions(project, task as Parameters<typeof scheduleOptions>[1], run)[0]!.onPress();
    expect(questions.titles()).toEqual([]);
    run.mock.calls[0]![2]!();
    expect(questions.titles()).toEqual(['Started']);
  });
});
