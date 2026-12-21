// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu rows of who launched whom (session-launches.ts): the node test of the file (test/session-launches.test.js) covers the squad;
// here a session that started others which are not in a squad, and what opening the squad's messages does.
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn() }));

import { alertOnTarget } from '../../ui/overlay-target';
import { createSessionLaunches } from './session-launches';
import type { PSession } from './types';
import { partly } from '../../../../testing/stand-in';

const sessions: PSession[] = [
  { sessionId: 'lead', name: 'Fix parser', squadName: 'lead' },
  { sessionId: 'a', summary: 'Write the tests', launchedBy: 'lead', squadName: 'tester' },
  { sessionId: 'b', summary: 'Plain child', launchedBy: 'lead' },
];

afterEach(() => { vi.clearAllMocks(); });

function make() {
  const env = { sessionMap: new Map(sessions.map(s => [s.sessionId, s])), openFileInWindow: vi.fn() };
  return { env, launches: createSessionLaunches(env) };
}

describe('the launch menu rows', () => {
  test('the sessions a session launched, with the squad name of each or none', () => {
    const { launches } = make();
    const open = vi.fn();
    const lead = sessions.at(0) ?? { sessionId: 'lead' };
    const items = launches.launchMenuItems(lead, launches.buildLaunchIndex(sessions), open);
    const launched = items.find(item => item.label === 'Launched sessions');
    expect(launched?.submenu?.map(row => row.hint)).toEqual(['tester', '']);
    launched?.submenu?.[1]?.onClick?.();
    expect(open).toHaveBeenCalledWith(sessions[2]);
    expect(items.map(item => item.label)).toEqual(['Launched sessions', 'Squad messages']);
  });

  test('a session that nobody launched and that launched nothing has no rows', () => {
    const { launches } = make();
    expect(launches.launchMenuItems({ sessionId: 'x' }, launches.buildLaunchIndex(sessions), vi.fn())).toEqual([]);
  });

  test('the squad\'s messages open in a window, or the reason they cannot is shown', async () => {
    const { env, launches } = make();
    window.api = partly<typeof window.api>({ getSquadStory: vi.fn().mockResolvedValueOnce({ file: '/demo/story.md' }).mockResolvedValueOnce({ error: 'no story yet' }) });
    await launches.openSquadMessages({ sessionId: 'lead' });
    expect(env.openFileInWindow).toHaveBeenCalledWith('/demo/story.md');
    await launches.openSquadMessages({ sessionId: 'lead' });
    expect(alertOnTarget).toHaveBeenCalledWith('no story yet');
  });

  test('the index is made once for what is drawn at once, and again for the next drawing', async () => {
    const { launches } = make();
    const first = launches.currentLaunchIndex();
    expect(launches.currentLaunchIndex()).toBe(first);
    await Promise.resolve();
    expect(launches.currentLaunchIndex()).not.toBe(first);
  });
});
